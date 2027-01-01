// 真机测试 mock provider，无网络返回脚本化响应并记录请求。关键导出：name、inject、root、plain、apply。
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
} from './mock-directive.ts';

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
