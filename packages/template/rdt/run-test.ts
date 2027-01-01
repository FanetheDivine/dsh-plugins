#!/usr/bin/env node
// 真机测试后端驱动：基于通用 session-ops 验证 dsh-plugin-template（A1、B1–B7）。
import assert from 'node:assert/strict';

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
  runToolTurn,
  runTurn,
  updatePluginConfig,
} from '../../../.agents/skills/real-device-test/scripts/session-ops.ts';

/** 帮助文本。 */
const HELP = [
  '在隔离真实宿主中运行后端真机用例（A1、B1–B7），结果写入 profile 目录的 results.json。',
  '用法: node .agents/skills/real-device-test/scripts/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

const TOOL_NAME = 'demo_echo';
const BASE_CONFIG = { prefix: 'rdt' };

/** 运行后端真机测试。 */
async function main(): Promise<void> {
  const { stateFile, state } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const handle = await bootIsolatedRuntime(state, stateFile);
  const runner = createRdtTestRunner(state.profileDir, 'results.json');
  const config = (patch: Record<string, unknown> = {}) =>
    updatePluginConfig(handle, { ...BASE_CONFIG, ...patch });

  try {
    const a1Pass = await runner.check('A1 隔离环境、版本对齐、插件装载与仓库 dist 一致', async () =>
      assertPluginDistAligned(handle),
    );
    if (!a1Pass) throw new Error('装载失败，中止后续用例');

    await runner.check('B1 模型调用 demo_echo 并收到回显', async () => {
      await config();
      const a = await createSession(handle, { sessionId: 'rdt-echo' });
      const calls = await runToolTurn(handle, a, { name: TOOL_NAME, args: { text: 'hello' } });
      assert(callHasTool(calls[0], TOOL_NAME), '首个请求未携带 demo_echo');
      assert.equal(calls.length, 2, '应为工具调用与最终回复两次请求');
      const out = readToolResults(a);
      assert.equal(out.length, 1);
      assert.equal(out[0], `[rdt] (session ${a.id}) hello`);
      return { toolResult: out[0] };
    });

    await runner.check('B2 热更新 prefix 后回显使用新前缀', async () => {
      const entry = getPluginEntry(handle);
      assert(entry);
      const fiberId = entry.fiber.id;
      await config({ prefix: 'hot' });
      assert.equal(entry.fiber.state, FIBER_ACTIVE);
      assert.equal(entry.fiber.id, fiberId, 'volatile 配置不应重新挂载插件');
      const a = await createSession(handle, { sessionId: 'rdt-prefix' });
      await runToolTurn(handle, a, { name: TOOL_NAME, args: { text: 'again' } });
      const out = readToolResults(a);
      assert(out[0]?.startsWith('[hot] '), `回显前缀错误：${String(out[0])}`);
      return { toolResult: out[0], sameInstance: true };
    });

    await runner.check('B3 demoEnabled=false 时工具不出现在请求中', async () => {
      const entry = getPluginEntry(handle);
      assert(entry);
      await config({ demoEnabled: false });
      assert.equal(entry.fiber.state, FIBER_ACTIVE);
      const a = await createSession(handle, { sessionId: 'rdt-disabled' });
      const calls = await runToolTurn(handle, a, { name: TOOL_NAME, args: { text: 'off' } });
      assert(!calls.some((call) => callHasTool(call, TOOL_NAME)), '停用后请求仍携带 demo_echo');
      assert.equal(readToolResults(a).length, 0);
      return { requests: calls.length };
    });

    await runner.check('B4 未知配置键使插件加载失败，恢复后重新激活', async () => {
      const entry = getPluginEntry(handle);
      assert(entry);
      let rejected = false;
      try {
        await config({ unknownKey: 1 });
      } catch (err) {
        rejected = true;
        assert.match(String(err), /unknown config key/, `错误信息应指出未知键：${String(err)}`);
      }
      if (!rejected) {
        assert.equal(entry.fiber.state, FIBER_FAILED, '未知键时插件应处于加载失败状态');
      }
      const a = await createSession(handle, { sessionId: 'rdt-bad-config' });
      const calls = await runToolTurn(handle, a, { name: TOOL_NAME, args: { text: 'bad' } });
      assert(!calls.some((call) => callHasTool(call, TOOL_NAME)), '加载失败时请求仍携带 demo_echo');
      await config();
      assert.equal(entry.fiber.state, FIBER_ACTIVE, '恢复配置后插件应重新激活');
      return { rejectedAtUpdate: rejected, recovered: true };
    });

    await runner.check('B5 热重载不重启：工具随配置重新注册', async () => {
      const entry = getPluginEntry(handle);
      assert(entry);
      await config({ prefix: 'rdt', demoEnabled: true });
      const fiberId = entry.fiber.id;
      assert(fiberId, '插件未激活');
      const description = () => handle.ctx.tools.get(TOOL_NAME)?.description ?? '';

      await config({ demoEnabled: true, prefix: 'live' });
      assert.equal(entry.fiber.id, fiberId, '改 prefix 后插件被重新挂载');
      assert(description().includes('live'), `工具说明未使用新前缀：${description()}`);

      await config({ demoEnabled: false, prefix: 'live' });
      assert.equal(entry.fiber.id, fiberId, '注销工具时插件被重新挂载');
      assert.equal(handle.ctx.tools.get(TOOL_NAME), undefined, '关闭后工具仍然注册');

      await config({ demoEnabled: true, prefix: 'back' });
      assert.equal(entry.fiber.id, fiberId, '注册工具时插件被重新挂载');
      assert(description().includes('back'), `工具未按新前缀重新注册：${description()}`);

      const a = await createSession(handle, { sessionId: 'rdt-hot' });
      await runToolTurn(handle, a, { name: TOOL_NAME, args: { text: 'hot' } });
      assert.equal(readToolResults(a)[0], `[back] (session ${a.id}) hot`);
      return { fiberId, prefix: 'back' };
    });

    await runner.check('B6 内联 MOCK_TEXT 控制定向回复且仅作用于当前回合', async () => {
      await config({ prefix: 'rdt', demoEnabled: true });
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

    await runner.check('B7 内联 MOCK_TOOL 支持单步多工具并行调用及未注册工具原子拦截', async () => {
      await config({ prefix: 'rdt', demoEnabled: true });
      const a = await createSession(handle, { sessionId: 'rdt-mock-tool' });
      const multiCalls = await runToolTurn(handle, a, [
        { name: TOOL_NAME, args: { text: 'first' } },
        { name: TOOL_NAME, args: { text: 'second' } },
      ]);
      assert.equal(multiCalls.length, 2, '单回合多工具并行调用应仅产生两次模型请求');
      const multiResults = readToolResults(a);
      assert.equal(multiResults.length, 2, '应收到两条工具结果');
      assert.equal(multiResults[0], `[rdt] (session ${a.id}) first`);
      assert.equal(multiResults[1], `[rdt] (session ${a.id}) second`);
      const lastReply = readAssistantReplies(a).at(-1) ?? '';
      assert(lastReply.includes('first'), `汇总回复缺少 first：${lastReply}`);
      assert(lastReply.includes('second'), `汇总回复缺少 second：${lastReply}`);

      const blockedCalls = await runToolTurn(handle, a, [
        { name: TOOL_NAME, args: { text: 'should-not-run' } },
        { name: 'missing_tool', args: { a: 1 } },
      ]);
      assert.equal(blockedCalls.length, 1, '包含未注册工具时应原子拒绝且不发起工具调用');
      assert.equal(readToolResults(a).length, 2, '原子拒绝后不应新增任何工具结果');
      assert.equal(readAssistantReplies(a).at(-1), 'mock：工具不可用 (missing_tool)');
      return { toolResultCount: readToolResults(a).length, multiReply: lastReply };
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
