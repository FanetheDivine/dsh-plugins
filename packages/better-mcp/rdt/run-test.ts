#!/usr/bin/env node
// 真机测试后端驱动：基于通用 session-ops 与 MOCK_STEP 连续多步编排验证 dsh-plugin-better-mcp（A1、B1–B5）。
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  assertPluginDistAligned,
  bootIsolatedRuntime,
  callHasTool,
  createRdtTestRunner,
  createSession,
  FIBER_ACTIVE,
  FIBER_FAILED,
  getPluginEntry,
  parseRdtCliArgs,
  readAssistantReplies,
  readToolResults,
  runStepsTurn,
  runToolTurn,
  runTurn,
  updatePluginConfig,
} from '../../../.agents/skills/real-device-test/scripts/session-ops.ts';

/** 帮助文本。 */
const HELP = [
  '在隔离真实宿主中运行 better-mcp 后端真机用例（A1、B1–B5），结果写入 profile 目录的 results.json。',
  '用法: node .agents/skills/real-device-test/scripts/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

const MANAGE_TOOL = 'mcp_manage';

/** 运行后端真机测试。 */
async function main(): Promise<void> {
  const { stateFile, state } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const handle = await bootIsolatedRuntime(state, stateFile);
  const runner = createRdtTestRunner(state.profileDir, 'results.json');
  const mcpServerScript = path.join(state.profileDir, 'test-mcp-server.ts');

  const waitForTool = async (name: string, present: boolean, timeoutMs = 20_000): Promise<void> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (Boolean(handle.ctx.tools.get(name)) === present) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`等待工具 ${name} ${present ? '注册' : '注销'}超时`);
  };

  try {
    const a1Pass = await runner.check(
      `A1 隔离环境、${state.dshVersion} 版本对齐、插件装载与仓库 dist 一致`,
      async () => {
        const info = await assertPluginDistAligned(handle);
        assert(handle.ctx.tools.get(MANAGE_TOOL), '未注册 mcp_manage 工具');
        return info;
      },
    );
    if (!a1Pass) throw new Error('装载失败，中止后续用例');

    await runner.check(
      'B1 volatile 配置热更新挂载本地 stdio MCP 服务器（不重挂插件）',
      async () => {
        const entry = getPluginEntry(handle);
        assert(entry);
        const fiberId = entry.fiber.id;
        await updatePluginConfig(handle, {
          servers: {
            demo: {
              description: 'Isolated RDT stdio MCP server',
              transport: 'stdio',
              command: process.execPath,
              args: [mcpServerScript],
              lazy: true,
            },
          },
        });
        assert.equal(entry.fiber.state, FIBER_ACTIVE);
        assert.equal(entry.fiber.id, fiberId, 'volatile servers 配置不应重挂插件');
        await waitForTool('mcp__demo__ping_mcp', true);
        return { fiberId, tool: 'mcp__demo__ping_mcp' };
      },
    );

    await runner.check(
      'B2 lazy 会话可见性：默认隐藏，单 turn 多步 active 后调用，Turn 结束重置',
      async () => {
        const a = await createSession(handle, { sessionId: 'rdt-lazy' });
        const calls1 = await runStepsTurn(handle, a, [
          {
            kind: 'tool-calls',
            calls: [{ name: MANAGE_TOOL, args: { command: 'active', server: 'demo' } }],
          },
          {
            kind: 'tool-calls',
            calls: [{ name: 'mcp__demo__ping_mcp', args: { text: 'hello' } }],
          },
        ]);
        assert(callHasTool(calls1[0], MANAGE_TOOL), '首轮请求未携带 mcp_manage');
        assert(!callHasTool(calls1[0], 'mcp__demo__ping_mcp'), 'lazy 服务器工具首轮不应可见');
        assert.equal(calls1.length, 3, '应依次经历 mcp_manage、ping_mcp 与最终回复三次请求');
        assert(callHasTool(calls1[1], 'mcp__demo__ping_mcp'), 'active 后次步请求应携带 ping_mcp');
        const out = readToolResults(a);
        assert(
          out.some((text) => text.includes('pong:hello')),
          `未收到 MCP 工具输出：${out.join(' | ')}`,
        );

        // 第二轮验证 turn/end 后默认恢复隐藏，再次经连续两步重新激活并调用
        const calls2 = await runStepsTurn(handle, a, [
          {
            kind: 'tool-calls',
            calls: [{ name: MANAGE_TOOL, args: { command: 'active', server: 'demo' } }],
          },
          {
            kind: 'tool-calls',
            calls: [{ name: 'mcp__demo__ping_mcp', args: { text: 'second' } }],
          },
        ]);
        assert(!callHasTool(calls2[0], 'mcp__demo__ping_mcp'), 'Turn 结束后下一轮默认应再次隐藏');
        assert(callHasTool(calls2[1], 'mcp__demo__ping_mcp'), '重新 active 后次步应恢复可见');
        return { turn1Calls: calls1.length, turn2Calls: calls2.length, turn2Reset: true };
      },
    );

    await runner.check('B3 严格配置校验拒绝未知键，恢复后重新激活', async () => {
      const entry = getPluginEntry(handle);
      assert(entry);
      let rejected = false;
      try {
        await updatePluginConfig(handle, { unknownKey: 1 });
      } catch (err) {
        rejected = true;
        assert.match(String(err), /unknown config key/, `错误信息应指出未知键：${String(err)}`);
      }
      if (!rejected) {
        assert.equal(entry.fiber.state, FIBER_FAILED, '未知键时插件应处于加载失败状态');
      }
      await updatePluginConfig(handle, { servers: {} });
      await waitForTool('mcp__demo__ping_mcp', false);
      assert.equal(entry.fiber.state, FIBER_ACTIVE, '恢复配置后插件应重新激活');
      return { rejectedAtUpdate: rejected, recovered: true };
    });

    await runner.check('B4 内联 MOCK_TEXT 控制定向回复且仅作用于当前回合', async () => {
      const a = await createSession(handle, { sessionId: 'rdt-mock-text' });
      await runTurn(handle, a, 'MOCK_TEXT:第一行\n  第二行');
      await runTurn(handle, a, 'MOCK_TEXT:   ');
      await runTurn(handle, a, '普通消息');
      const replies = readAssistantReplies(a);
      assert.deepEqual(replies, [
        '第一行\n  第二行',
        'mock：MOCK_TEXT 缺少文本内容',
        'mock：已收到',
      ]);
      return { replies };
    });

    await runner.check('B5 内联 MOCK_TOOL 支持单步多工具并行调用及未注册工具原子拦截', async () => {
      await updatePluginConfig(handle, {
        servers: {
          demo: {
            description: 'Isolated RDT stdio MCP server',
            transport: 'stdio',
            command: process.execPath,
            args: [mcpServerScript],
            lazy: false,
          },
        },
      });
      await waitForTool('mcp__demo__ping_mcp', true);
      const a = await createSession(handle, { sessionId: 'rdt-mock-tool' });

      const multiCalls = await runToolTurn(handle, a, [
        { name: 'mcp__demo__ping_mcp', args: { text: 'first' } },
        { name: 'mcp__demo__ping_mcp', args: { text: 'second' } },
      ]);
      assert.equal(multiCalls.length, 2, '单回合多工具并行调用应仅产生两次模型请求');
      const multiResults = readToolResults(a);
      assert.equal(multiResults.length, 2, '应收到两条工具结果');
      assert(multiResults[0]?.includes('pong:first'), `首条工具结果错误：${multiResults[0]}`);
      assert(multiResults[1]?.includes('pong:second'), `次条工具结果错误：${multiResults[1]}`);
      const lastReply = readAssistantReplies(a).at(-1) ?? '';
      assert(lastReply.includes('pong:first'), `汇总回复缺少 first：${lastReply}`);
      assert(lastReply.includes('pong:second'), `汇总回复缺少 second：${lastReply}`);

      // Turn 结束后 better-mcp 会重置全部服务器为 inactive，新建会话验证首轮混合可用与未注册工具的原子拦截。
      const blockedAgent = await createSession(handle, { sessionId: 'rdt-mock-tool-blocked' });
      const blockedCalls = await runToolTurn(handle, blockedAgent, [
        { name: 'mcp__demo__ping_mcp', args: { text: 'should-not-run' } },
        { name: 'missing_tool', args: { a: 1 } },
      ]);
      assert.equal(blockedCalls.length, 1, '包含未注册工具时应原子拒绝且不发起工具调用');
      assert.equal(readToolResults(blockedAgent).length, 0, '原子拒绝后不应新增任何工具结果');
      assert.equal(readAssistantReplies(blockedAgent).at(-1), 'mock：工具不可用 (missing_tool)');

      await updatePluginConfig(handle, { servers: {} });
      await waitForTool('mcp__demo__ping_mcp', false);
      return { toolResultCount: multiResults.length, multiReply: lastReply };
    });

    const summary = runner.writeResults();
    console.log('RDT_DONE', JSON.stringify({ pass: summary.pass, fail: summary.fail }));
    if (process.env.RDT_KEEPALIVE === '1') {
      console.log('RDT_KEEPALIVE');
    } else {
      await handle.shutdown(summary.fail ? 1 : 0);
    }
  } catch (err) {
    console.error(err);
    runner.recordFatal(err);
    runner.writeResults();
    await handle.shutdown(1);
  }
}

await main();
