#!/usr/bin/env node
// 真机测试后端驱动：基于通用 session-ops 验证 dsh-plugin-meta-tools（A1、B1–B6）。
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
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
  runToolTurn,
  runTurn,
  updatePluginConfig,
} from '../../../.agents/skills/real-device-test/scripts/session-ops.ts';

/** 帮助文本。 */
const HELP = [
  '在隔离真实宿主中运行 meta-tools 后端真机用例（A1、B1–B6），结果写入 profile 目录的 results.json。',
  '用法: node .agents/skills/real-device-test/scripts/run-test.ts [--profile <名称> | --state <路径>]',
  '传入 --profile 时自动定位系统临时目录下的 rdt-state.json；未传参数时读取环境变量 RDT_STATE_FILE；RDT_KEEPALIVE=1 时结束后保留运行时。',
].join('\n');

/** 运行后端真机测试。 */
async function main(): Promise<void> {
  const { stateFile, state } = parseRdtCliArgs(process.argv.slice(2), HELP);
  const handle = await bootIsolatedRuntime(state, stateFile);
  const runner = createRdtTestRunner(state.profileDir, 'results.json');

  try {
    const a1Pass = await runner.check(
      'A1 隔离环境、版本对齐、插件装载与仓库 dist 一致',
      async () => {
        const info = await assertPluginDistAligned(handle);
        assert(handle.ctx.tools.get('workspace_list'), 'workspace_list 未注册');
        assert(handle.ctx.tools.get('list_models'), 'list_models 未注册');
        assert(handle.ctx.tools.get('list_presets'), 'list_presets 未注册');
        return info;
      },
    );
    if (!a1Pass) throw new Error('装载失败，中止后续用例');

    await runner.check(
      'B1 默认元工具可用：单步并行调用 workspace_list、list_models、list_presets 与 session_list',
      async () => {
        const a = await createSession(handle, { sessionId: 'rdt-meta-read' });
        const calls = await runToolTurn(handle, a, [
          { name: 'workspace_list' },
          { name: 'list_models' },
          { name: 'list_presets' },
          { name: 'session_list' },
        ]);
        assert.equal(calls.length, 2, '单回合四工具并行调用应产生两次模型请求');
        const res = readToolResults(a);
        assert.equal(res.length, 4, `应收到四条工具结果，实际 ${res.length}`);
        assert(res[0]?.includes('test-workspace'), `workspace_list 缺少隔离工作区：${res[0]}`);
        assert(res[1]?.includes('mock-model'), `list_models 缺少 mock-model：${res[1]}`);
        assert(res[2]?.includes('standard'), `list_presets 缺少 standard：${res[2]}`);
        return {
          tools: ['workspace_list', 'list_models', 'list_presets', 'session_list'],
          resultCount: res.length,
        };
      },
    );

    await runner.check(
      'B2 隔离目录工作区增改删闭环（workspace_create / rename / remove）',
      async () => {
        const extraDir = path.join(state.runRoot, 'extra-workspace');
        mkdirSync(extraDir, { recursive: true });
        try {
          const a = await createSession(handle, { sessionId: 'rdt-workspace-crud' });
          await runToolTurn(handle, a, {
            name: 'workspace_create',
            args: { path: extraDir, title: 'RDT Extra' },
          });
          const createdText = readToolResults(a).at(-1) ?? '';
          assert(
            createdText.includes('workspace created: RDT Extra'),
            `workspace_create 结果异常：${createdText}`,
          );
          const idMatch = /^id:\s*(\S+)$/m.exec(createdText);
          assert(idMatch?.[1], `workspace_create 未返回工作区 id：${createdText}`);
          const workspaceId = idMatch[1];

          await runToolTurn(handle, a, {
            name: 'workspace_rename',
            args: { workspace_id: workspaceId, title: 'RDT Renamed' },
          });
          const renamedText = readToolResults(a).at(-1) ?? '';
          assert(
            renamedText.includes('workspace renamed: RDT Renamed'),
            `workspace_rename 结果异常：${renamedText}`,
          );

          await runToolTurn(handle, a, {
            name: 'workspace_remove',
            args: { workspace_id: workspaceId },
          });
          const removedText = readToolResults(a).at(-1) ?? '';
          assert(
            removedText.includes(`removed workspace ${workspaceId}`),
            `workspace_remove 结果异常：${removedText}`,
          );
          return { workspaceId, removed: true };
        } finally {
          rmSync(extraDir, { recursive: true, force: true });
        }
      },
    );

    await runner.check('B3 volatile 工具开关热更新不重启：关闭与恢复 workspace_list', async () => {
      const entry = getPluginEntry(handle);
      assert(entry);
      const fiberId = entry.fiber.id;
      await updatePluginConfig(handle, { workspace_list: false });
      assert.equal(entry.fiber.id, fiberId, 'volatile 工具开关热更新不应重启插件');
      assert.equal(handle.ctx.tools.get('workspace_list'), undefined, '关闭后不应注册');

      const a = await createSession(handle, { sessionId: 'rdt-toggle-off' });
      const offCalls = await runToolTurn(handle, a, { name: 'workspace_list' });
      assert.equal(offCalls.length, 1);
      assert(!callHasTool(offCalls[0], 'workspace_list'), '关闭后 workspace_list 不应出现在请求中');
      assert(callHasTool(offCalls[0], 'list_models'), '其他开启的工具应继续存在');

      await updatePluginConfig(handle, { workspace_list: true });
      assert.equal(entry.fiber.id, fiberId, '恢复开关同样不应重启插件');
      assert(handle.ctx.tools.get('workspace_list'), '恢复后 workspace_list 应重新注册');

      const b = await createSession(handle, { sessionId: 'rdt-toggle-on' });
      const onCalls = await runToolTurn(handle, b, { name: 'workspace_list' });
      assert.equal(onCalls.length, 2);
      assert(callHasTool(onCalls[0], 'workspace_list'), '恢复后 workspace_list 应重新可见');
      return { fiberId, restored: true };
    });

    await runner.check('B4 严格配置校验拒绝未知键与半配默认模型，恢复后重新激活', async () => {
      const entry = getPluginEntry(handle);
      assert(entry);
      let rejectedUnknown = false;
      try {
        await updatePluginConfig(handle, { bogus: 1 });
      } catch {
        rejectedUnknown = true;
      }
      assert(
        rejectedUnknown || entry.fiber.state === FIBER_FAILED,
        `未知配置键应被拒绝，实际 state=${entry.fiber.state}`,
      );

      let rejectedHalfModel = false;
      try {
        await updatePluginConfig(handle, { session_provider: 'mock', session_model: '' });
      } catch {
        rejectedHalfModel = true;
      }
      assert(
        rejectedHalfModel || entry.fiber.state === FIBER_FAILED,
        `半配默认模型应被拒绝，实际 state=${entry.fiber.state}`,
      );

      await updatePluginConfig(handle, {});
      assert.equal(entry.fiber.state, FIBER_ACTIVE, '恢复默认配置后插件应重新激活');
      assert(handle.ctx.tools.get('workspace_list'), '恢复后 workspace_list 应恢复注册');
      return { rejectedUnknown, rejectedHalfModel, recovered: true };
    });

    await runner.check('B5 内联 MOCK_TEXT 控制定向回复且仅作用于当前回合', async () => {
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

    await runner.check('B6 内联 MOCK_TOOL 支持单步多工具并行调用及未注册工具原子拦截', async () => {
      const a = await createSession(handle, { sessionId: 'rdt-mock-tool' });
      const multiCalls = await runToolTurn(handle, a, [
        { name: 'workspace_list' },
        { name: 'list_models' },
      ]);
      assert.equal(multiCalls.length, 2, '单回合多工具并行调用应仅产生两次模型请求');
      const multiResults = readToolResults(a);
      assert.equal(multiResults.length, 2, '应收到两条工具结果');
      assert(multiResults[0]?.includes('test-workspace'), `首条工具结果错误：${multiResults[0]}`);
      assert(multiResults[1]?.includes('mock-model'), `次条工具结果错误：${multiResults[1]}`);
      const lastReply = readAssistantReplies(a).at(-1) ?? '';
      assert(lastReply.includes('test-workspace'), `汇总回复缺少工作区：${lastReply}`);
      assert(lastReply.includes('mock-model'), `汇总回复缺少模型：${lastReply}`);

      const blockedCalls = await runToolTurn(handle, a, [
        { name: 'workspace_list' },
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
