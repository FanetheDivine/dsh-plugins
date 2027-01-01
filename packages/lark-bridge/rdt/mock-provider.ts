// 真机测试 mock provider，无网络按内联指令或阻塞标记返回脚本化响应并记录请求。关键导出：name、inject、root、plain、apply。
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  isToolResultMessage,
  type MockMessage,
  type MockToolSpec,
  plain,
  planMockResponse,
} from '../../../.agents/skills/real-device-test/scripts/mock-directive.ts';

export type {
  MockContentBlock,
  MockMessage,
  MockToolSpec,
} from '../../../.agents/skills/real-device-test/scripts/mock-directive.ts';
export { plain };

/** 传给流式模型的请求结构。 */
export interface MockStreamOptions {
  provider?: string;
  signal?: AbortSignal;
  messages: readonly MockMessage[];
  tools?: readonly MockToolSpec[];
}

/** 异步阻塞门状态。 */
interface HoldGate {
  promise: Promise<void>;
  release: () => void;
  consumed: boolean;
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

/** 注册 mock LLM adapter 并向测试上下文暴露调用记录与运行门控制。 */
export function apply(ctx: MockHostContext): void {
  class Mock extends LlmAdapter {
    calls: MockStreamOptions[] = [];
    holdGates = new Map<string, HoldGate>();

    createHold(key: string): () => void {
      let release: () => void = () => {};
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      this.holdGates.set(key, { promise, release, consumed: false });
      return release;
    }

    releaseHold(key: string): void {
      const gate = this.holdGates.get(key);
      if (gate) {
        this.holdGates.delete(key);
        gate.release();
      }
    }

    releaseAllHolds(): void {
      for (const gate of this.holdGates.values()) gate.release();
      this.holdGates.clear();
    }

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
      // 宿主会在用户消息后追加运行时上下文，因此读取最后一条 assistant 之后的全部用户消息
      const lastAssistant = o.messages.map((m) => m.role).lastIndexOf('assistant');
      const userText = plain(o.messages.slice(lastAssistant + 1).filter((m) => m.role === 'user'));
      const holdMarker = /HOLD_CASE:(\S+)/.exec(userText);

      // 异步阻塞门：运行中会话分叉用例需要模型请求挂起直到测试释放门
      if (!isToolResultMessage(last) && holdMarker?.[1]) {
        const gate = this.holdGates.get(holdMarker[1]);
        if (gate && !gate.consumed) {
          gate.consumed = true;
          await new Promise<void>((resolve) => {
            const done = (): void => {
              o.signal?.removeEventListener('abort', done);
              resolve();
            };
            o.signal?.addEventListener('abort', done, { once: true });
            void gate.promise.then(done);
          });
          if (o.signal?.aborted) {
            yield {
              type: 'finish',
              reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } },
            };
            return;
          }
          const text = 'mock：进行中完成';
          yield { type: 'block-end', index: 0, block: { type: 'text', text } };
          yield usage(text.length);
          yield { type: 'finish', reason: { kind: 'stop' } };
          return;
        }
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
