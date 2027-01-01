// 真机测试 mock provider：无网络返回固定回复，或按标记触发报错与分步工具调用，并记录请求到 requests.jsonl。关键导出：name、inject、root、apply。
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  hasInlineDirectiveTurn,
  type MockContentBlock,
  type MockMessage,
  type MockToolSpec,
  plain,
  planMockResponse,
} from '../../../.agents/skills/real-device-test/scripts/mock-directive.ts';

export type { MockContentBlock, MockMessage, MockToolSpec };
export { plain };

/** 分步工具调用的单个调用。 */
interface MockToolCall {
  name: string;
  args: Record<string, unknown>;
}

/** 传给流式模型的请求结构。 */
interface MockStreamOptions {
  provider?: string;
  signal?: AbortSignal;
  messages?: readonly MockMessage[];
  tools?: readonly MockToolSpec[];
}

/** 最小 Cordis 宿主上下文。 */
interface MockHostContext {
  llm: { registerAdapter(providers: string[], adapter: unknown): void };
  provide(name: string, value: unknown): void;
}

/** 隔离 profile 目录，优先使用 RDT_PROFILE_DIR。 */
export const root = process.env.RDT_PROFILE_DIR ?? dirname(fileURLToPath(import.meta.url));

const dshPkg = process.env.RDT_DSH_PKG;
if (!dshPkg) {
  throw new Error('RDT_DSH_PKG 必填：mock-provider 禁止回退到全局 @deepseek-ai/dsh');
}
const req = createRequire(dshPkg);
const { LlmAdapter } = (await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-llm')).href)) as {
  LlmAdapter: new () => object;
};

/** 插件注册名。 */
export const name = 'rdt-mock';

/** 注入的宿主服务列表。 */
export const inject = ['llm'];

/** 从消息的 text 块拼出纯文本。 */
function textOf(messages: readonly MockMessage[] | undefined): string {
  return (messages ?? [])
    .flatMap((message) => message?.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n');
}

/** `[RDT_TOOL_STEP]` 各模型步的真实工具调用；shell 取当前请求声明的那一个。 */
function toolStepCalls(shell: string): MockToolCall[][] {
  return [
    [
      { name: 'write', args: { file_path: 'notes/step.txt', content: 'rdt-step-old\n' } },
      { name: 'glob', args: { pattern: '*.ts' } },
      { name: 'grep', args: { pattern: '.', include: '*.ts' } },
      { name: shell, args: { command: 'echo rdt-step-shell' } },
      { name: 'job_output', args: { job_id: 'rdt-missing' } },
    ],
    [
      {
        name: 'edit',
        args: {
          file_path: 'notes/step.txt',
          old_string: 'rdt-step-old',
          new_string: 'rdt-step-new',
        },
      },
      { name: 'glob', args: { pattern: '/*.txt', path: 'notes' } },
    ],
  ];
}

/** 写入就绪标记，等待测试驱动在模型步进行中完成工具变更后放行。 */
async function waitForStepRelease(signal: AbortSignal | undefined): Promise<void> {
  const release = join(root, 'tool-step.go');
  writeFileSync(join(root, 'tool-step.ready'), '');
  const deadline = Date.now() + 30000;
  while (!existsSync(release)) {
    if (signal?.aborted || Date.now() > deadline) throw new Error('等待工具步放行超时');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  rmSync(release);
}

/** 等待请求被用户中止；缺省信号或已中止时立即返回。 */
function waitForAbort(signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

/** 注册 mock LLM adapter 并向测试上下文暴露调用记录。 */
export function apply(ctx: MockHostContext): void {
  class Mock extends LlmAdapter {
    calls: MockStreamOptions[] = [];

    providerInfo(id: string): { id: string; name: string } {
      return { id, name: 'Real device test mock' };
    }

    async listModels(
      provider: string,
    ): Promise<{ provider: string; id: string; name: string; inputModalities: string[] }[]> {
      return [{ provider, id: 'mock-model', name: 'mock-model', inputModalities: ['text'] }];
    }

    async resolveModel(
      provider: string,
      model: string,
    ): Promise<{ provider: string; id: string; name: string; inputModalities: string[] }> {
      return { provider, id: model, name: model, inputModalities: ['text'] };
    }

    async *stream(o: MockStreamOptions): AsyncGenerator<Record<string, unknown>> {
      if (o.signal?.aborted) {
        yield {
          type: 'finish',
          reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } },
        };
        return;
      }
      this.calls.push(o);
      try {
        appendFileSync(
          join(root, 'requests.jsonl'),
          `${JSON.stringify(o, (k, v) => (k === 'signal' ? undefined : v))}\n`,
        );
      } catch {
        // 记录失败不影响响应
      }
      const messages = o.messages ?? [];
      if (hasInlineDirectiveTurn(messages)) {
        const plan = planMockResponse({ messages, tools: o.tools });
        if (plan.kind === 'finish-error') {
          yield {
            type: 'finish',
            reason: { kind: 'error', failure: { message: plan.message, code: 'INTERNAL' } },
          };
          return;
        }
        if (plan.kind === 'tool-calls') {
          for (let index = 0; index < plan.calls.length; index += 1) {
            const call = plan.calls[index];
            if (!call) continue;
            const id =
              plan.calls.length === 1
                ? `mock-${this.calls.length}`
                : `mock-${this.calls.length}-${index + 1}`;
            yield {
              type: 'block-end',
              index,
              block: {
                type: 'tool-call',
                id,
                name: call.name,
                arguments: call.arguments,
              },
            };
          }
          yield {
            type: 'usage',
            usage: {
              inputTokens: Math.ceil(plain(messages).length / 4) + 1,
              outputTokens: plan.calls.length * 20,
            },
          };
          yield { type: 'finish', reason: { kind: 'tool-calls' } };
          return;
        }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: plan.text } };
        yield {
          type: 'usage',
          usage: {
            inputTokens: Math.ceil(plain(messages).length / 4) + 1,
            outputTokens: plan.text.length,
          },
        };
        yield { type: 'finish', reason: { kind: 'stop' } };
        return;
      }
      let waitAbortActive = false;
      for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
        const message = messages[idx];
        if (message?.role !== 'user') continue;
        const text = textOf([message]).trim();
        if (text === '' || text.startsWith('<system-reminder>')) continue;
        waitAbortActive = text.includes('[RDT_WAIT_ABORT]');
        break;
      }
      if (waitAbortActive) {
        yield {
          type: 'block-end',
          index: 0,
          block: { type: 'text', text: 'mock：等待中止' },
        };
        const ready = join(root, 'wait-abort.ready');
        writeFileSync(ready, '');
        try {
          await waitForAbort(o.signal);
        } finally {
          rmSync(ready, { force: true });
        }
        yield {
          type: 'finish',
          reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } },
        };
        return;
      }
      let triggerIndex = -1;
      for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
        const msg = messages[idx];
        if (msg?.role === 'user' && textOf([msg]).includes('[RDT_FORCE_TURN_ERROR]')) {
          triggerIndex = idx;
          break;
        }
      }
      if (triggerIndex >= 0) {
        const hasToolAfterTrigger = messages
          .slice(triggerIndex + 1)
          .some((message) => message?.role === 'tool');
        if (hasToolAfterTrigger) {
          yield {
            type: 'finish',
            reason: { kind: 'error', failure: { message: 'mock forced error', code: 'INTERNAL' } },
          };
          return;
        }
        yield {
          type: 'block-end',
          index: 0,
          block: { type: 'text', text: 'mock：第一段回复后出错' },
        };
        yield {
          type: 'block-end',
          index: 1,
          block: {
            type: 'tool-call',
            id: 'rdt-call-1',
            name: 'read',
            arguments: JSON.stringify({ file_path: 'README.md' }),
          },
        };
        yield { type: 'finish', reason: { kind: 'tool-calls' } };
        return;
      }
      const stepIndex = messages.findLastIndex(
        (message) => message?.role === 'user' && textOf([message]).includes('[RDT_TOOL_STEP]'),
      );
      if (stepIndex >= 0) {
        const shell = o.tools?.some((tool) => tool.name === 'bash') ? 'bash' : 'pwsh';
        const step = messages.slice(stepIndex).filter((m) => m?.role === 'assistant').length;
        const calls = toolStepCalls(shell)[step];
        if (calls !== undefined) {
          await waitForStepRelease(o.signal);
          for (const [index, call] of calls.entries()) {
            yield {
              type: 'block-end',
              index,
              block: {
                type: 'tool-call',
                id: `rdt-step-${step}-${index}`,
                name: call.name,
                arguments: JSON.stringify(call.args),
              },
            };
          }
          yield { type: 'finish', reason: { kind: 'tool-calls' } };
          return;
        }
      }
      const parallelIndex = messages.findLastIndex(
        (message) => message?.role === 'user' && textOf([message]).includes('[RDT_PARALLEL_SHELL]'),
      );
      if (parallelIndex >= 0 && !messages.slice(parallelIndex).some((m) => m?.role === 'tool')) {
        const isPtc = o.tools?.some((tool) => tool.name === 'run_code') === true;
        if (isPtc) {
          const code = [
            "const runShell = typeof tools.bash === 'function' ? tools.bash : tools.pwsh;",
            "const shellName = typeof tools.bash === 'function' ? 'bash' : 'pwsh';",
            'const [a, b] = await Promise.all([',
            "  runShell({ command: 'node notes/rdt-parallel-probe.mjs A', description: 'Parallel probe A' }),",
            "  runShell({ command: 'node notes/rdt-parallel-probe.mjs B', description: 'Parallel probe B' }),",
            ']);',
            'console.log(JSON.stringify({ shell: shellName, a, b }));',
          ].join('\n');
          yield {
            type: 'block-end',
            index: 0,
            block: {
              type: 'tool-call',
              id: 'rdt-par-ptc-0',
              name: 'run_code',
              arguments: JSON.stringify({ code, description: 'Parallel shell probe' }),
            },
          };
        } else {
          const shell = o.tools?.some((tool) => tool.name === 'bash') ? 'bash' : 'pwsh';
          const calls: MockToolCall[] = [
            { name: shell, args: { command: 'node notes/rdt-parallel-probe.mjs A' } },
            { name: shell, args: { command: 'node notes/rdt-parallel-probe.mjs B' } },
          ];
          for (const [index, call] of calls.entries()) {
            yield {
              type: 'block-end',
              index,
              block: {
                type: 'tool-call',
                id: `rdt-par-${index}`,
                name: call.name,
                arguments: JSON.stringify(call.args),
              },
            };
          }
        }
        yield { type: 'finish', reason: { kind: 'tool-calls' } };
        return;
      }
      const showcaseIndex = messages.findLastIndex(
        (message) =>
          message?.role === 'user' && textOf([message]).includes('演示更好的 grep 与 glob'),
      );
      const callsIndex = messages.findLastIndex(
        (message) =>
          message?.role === 'user' &&
          (textOf([message]).includes('[RDT_TOOL_CALLS]') ||
            textOf([message]).includes('演示更好的 grep 与 glob')),
      );
      if (callsIndex >= 0 && !messages.slice(callsIndex).some((m) => m?.role === 'tool')) {
        const calls = JSON.parse(
          readFileSync(join(root, 'tool-calls.json'), 'utf8'),
        ) as MockToolCall[];
        for (const [index, call] of calls.entries()) {
          yield {
            type: 'block-end',
            index,
            block: {
              type: 'tool-call',
              id: `rdt-call-${index}`,
              name: call.name,
              arguments: JSON.stringify(call.args),
            },
          };
        }
        yield { type: 'finish', reason: { kind: 'tool-calls' } };
        return;
      }
      const showcaseResults =
        showcaseIndex >= 0
          ? messages
              .slice(showcaseIndex + 1)
              .filter((message) => message?.role === 'tool')
              .map((message) => textOf([message]).replaceAll('\n', ' ').trim())
              .filter(Boolean)
          : [];
      const isClassicMarkdownSample = messages.some(
        (message) =>
          message?.role === 'user' && textOf([message]).includes('[RDT_CLASSIC_MARKDOWN]'),
      );
      let dirLinkRequest: 'dir' | 'file' | undefined;
      for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
        const msg = messages[idx];
        if (msg?.role !== 'user') continue;
        const match = /\[RDT_DIR_LINK:(dir|file)\]/.exec(textOf([msg]));
        if (match !== null) {
          dirLinkRequest = match[1] === 'file' ? 'file' : 'dir';
          break;
        }
      }
      let dirLinkText: string | undefined;
      if (dirLinkRequest !== undefined) {
        try {
          const linkTargets = JSON.parse(
            readFileSync(join(root, 'dir-link.json'), 'utf8'),
          ) as Record<string, unknown>;
          const target = linkTargets[dirLinkRequest];
          if (typeof target === 'string' && target.trim() !== '') {
            dirLinkText = `[${target}](${target})`;
          }
        } catch {
          // 缺少 dir-link.json 时按普通回复处理
        }
      }
      const text =
        dirLinkText ??
        (isClassicMarkdownSample
          ? [
              '# Classic Heading One',
              '',
              'Paragraph with **bold text**, `inline_code`, and [Example Link](https://example.com).',
              '',
              'Second paragraph for spacing check.',
              '',
              '> Blockquote sample line.',
              '',
              '- First item',
              '- Second item',
              '',
              '## Classic Heading Two',
              '',
              '### Classic Heading Three',
            ].join('\n')
          : showcaseIndex >= 0
            ? [
                'mock：搜索演示完成，工具调用见「轨迹」页签，结果如下：',
                ...showcaseResults.map((result) => `- ${result}`),
              ].join('\n')
            : 'mock：已收到');
      yield { type: 'block-end', index: 0, block: { type: 'text', text } };
      yield {
        type: 'usage',
        usage: {
          inputTokens: Math.ceil(textOf(o.messages).length / 4) + 1,
          outputTokens: text.length,
        },
      };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }
  const adapter = new Mock();
  ctx.llm.registerAdapter(['mock'], adapter);
  ctx.provide('rdtMock', adapter);
}
