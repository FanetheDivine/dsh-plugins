// 真机测试 mock provider，无网络返回脚本化响应并记录请求。关键导出：name、inject、MANAGE_TOOL、root、plain、apply。
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  type MockContentBlock,
  type MockMessage,
  type MockToolSpec,
  plain,
  planMockResponse,
} from '../../../.agents/skills/real-device-test/scripts/mock-directive.ts';

export type { MockContentBlock, MockMessage, MockToolSpec };
export { plain };

/** 传给流式模型的请求结构。 */
export interface MockStreamOptions {
  provider?: string;
  signal?: AbortSignal;
  messages: readonly MockMessage[];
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

/** MCP 控制工具名。 */
export const MANAGE_TOOL = 'mcp_manage';

/** 判断最后一条 tool-call 是否为指定的工具名。 */
function lastToolCallName(messages: readonly MockMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m?.role !== 'assistant') continue;
    const call = (m.content ?? []).findLast((b) => b.type === 'tool-call');
    if (call) return call.name;
  }
  return undefined;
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
      const usage = (out: number) => ({
        type: 'usage',
        usage: { inputTokens: Math.ceil(plain(o.messages).length / 4) + 1, outputTokens: out },
      });

      const last = o.messages.at(-1);
      // 找到本轮包含 MCP_CASE 的最近用户消息。
      let userText = '';
      for (let i = o.messages.length - 1; i >= 0; i -= 1) {
        const m = o.messages[i];
        if (m?.role === 'user') {
          const text = plain([m]);
          if (text.includes('MCP_CASE:')) {
            userText = text;
            break;
          }
        }
      }
      const match = /MCP_CASE:([^:\s]+):(\S+)/.exec(userText);
      const serverName = match?.[1];
      const payloadText = match?.[2];
      const mcpTool = serverName ? `mcp__${serverName}__ping_mcp` : undefined;
      const toolNames = new Set((o.tools ?? []).map((t) => t.name));

      const hasToolResult =
        last?.role === 'tool' || (last?.content ?? []).some((b) => b.type === 'tool-result');

      if (match && mcpTool) {
        if (hasToolResult) {
          const lastCalled = lastToolCallName(o.messages);
          if (lastCalled === MANAGE_TOOL && toolNames.has(mcpTool)) {
            yield {
              type: 'block-end',
              index: 0,
              block: {
                type: 'tool-call',
                id: `mock-${this.calls.length}`,
                name: mcpTool,
                arguments: JSON.stringify({ text: payloadText }),
              },
            };
            yield usage(20);
            yield { type: 'finish', reason: { kind: 'tool-calls' } };
            return;
          }
          const text = `mock：MCP 返回 ${plain([last])}`;
          yield { type: 'block-end', index: 0, block: { type: 'text', text } };
          yield usage(text.length);
          yield { type: 'finish', reason: { kind: 'stop' } };
          return;
        }

        if (toolNames.has(mcpTool)) {
          yield {
            type: 'block-end',
            index: 0,
            block: {
              type: 'tool-call',
              id: `mock-${this.calls.length}`,
              name: mcpTool,
              arguments: JSON.stringify({ text: payloadText }),
            },
          };
          yield usage(20);
          yield { type: 'finish', reason: { kind: 'tool-calls' } };
          return;
        }
        if (toolNames.has(MANAGE_TOOL)) {
          yield {
            type: 'block-end',
            index: 0,
            block: {
              type: 'tool-call',
              id: `mock-${this.calls.length}`,
              name: MANAGE_TOOL,
              arguments: JSON.stringify({ command: 'active', server: serverName }),
            },
          };
          yield usage(20);
          yield { type: 'finish', reason: { kind: 'tool-calls' } };
          return;
        }
        const text = 'mock：mcp_manage 不可用';
        yield { type: 'block-end', index: 0, block: { type: 'text', text } };
        yield usage(text.length);
        yield { type: 'finish', reason: { kind: 'stop' } };
        return;
      }

      const plan = planMockResponse({
        messages: o.messages,
        tools: o.tools,
      });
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
        yield usage(plan.calls.length * 20);
        yield { type: 'finish', reason: { kind: 'tool-calls' } };
        return;
      }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: plan.text } };
      yield usage(plan.text.length);
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }

  const adapter = new Mock();
  ctx.llm.registerAdapter(['mock'], adapter);
  ctx.provide('rdtMock', adapter);
}
