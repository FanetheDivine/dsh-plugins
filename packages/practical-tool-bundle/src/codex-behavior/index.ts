/**
 * 简洁模式行为子行：在 `preset-lite` 作用域内注册唯一 `complete: true` 完整系统提示词，
 * 并通过 `tools.setRoot()` 统一覆写简洁模式内 7 个核心文件与 shell 工具的顶层 `description`。
 */

import type { Context } from '../types.ts';
import {
  buildFileReferencesSection,
  buildLiteCompletePrompt,
  buildShellExitRule,
  buildUsingYourToolsSection,
  COMPLETE_SECTION_NAME,
  LITE_COMPLETE_PROMPT,
  type LitePromptOptions,
  type ResolvedCodexBehaviorOptions,
  resolveCodexBehaviorOptions,
} from './prompts.ts';
import { createLiteToolDescriptionRegistry, type LiteToolRegistryLike } from './tool-root.ts';

export {
  hasParameter,
  isGitBashTool,
  LITE_TOOL_DESCRIPTION_NAMES,
  type LiteToolDescriptionName,
  resolveLiteToolDescription,
  type ToolDescriptionTarget,
} from './tool-descriptions.ts';
export {
  createLiteToolDescriptionRegistry,
  type LiteToolDefinitionLike,
  type LiteToolRegistryLike,
  type LiteToolSourceLike,
  wrapLiteToolDefinition,
} from './tool-root.ts';
export {
  buildFileReferencesSection,
  buildLiteCompletePrompt,
  buildShellExitRule,
  buildUsingYourToolsSection,
  COMPLETE_SECTION_NAME,
  LITE_COMPLETE_PROMPT,
  type LitePromptOptions,
  type ResolvedCodexBehaviorOptions,
  resolveCodexBehaviorOptions,
};

/** 插件名，与 cordis.patch.yml 中预设子行的 id 一致。 */
export const name = 'codex-behavior';

/** 依赖系统提示词服务与工具注册服务。 */
export const inject = ['systemPrompt', 'tools'];

/** 完整系统提示词段注册结构。 */
export interface CompletePromptSection {
  readonly name: string;
  readonly order: number;
  readonly complete: true;
  readonly interpolate: false;
  readonly text: string;
}

/**
 * 按运行平台与可选工具开关构造简洁模式唯一完整静态系统提示词段。
 * @param platform - Node 运行平台标识（默认当前 `process.platform`）。
 * @param options - 可选工具组开关，缺省默认全开。
 */
export function createCompletePromptSection(
  platform: NodeJS.Platform = process.platform,
  options?: LitePromptOptions,
): CompletePromptSection {
  return {
    name: COMPLETE_SECTION_NAME,
    order: 0,
    complete: true,
    interpolate: false,
    text: buildLiteCompletePrompt(platform, options),
  };
}

/** 当前运行平台下的简洁模式唯一完整静态系统提示词段。 */
export const COMPLETE_SECTION: CompletePromptSection = createCompletePromptSection(
  process.platform,
);

/** 本行用到的宿主上下文。 */
type HostContext = Omit<Context, 'systemPrompt' | 'tools'> & {
  readonly systemPrompt: {
    section(spec: CompletePromptSection): () => void;
  };
  readonly tools?: {
    setRoot?(registry: LiteToolRegistryLike): () => void;
  };
};

/**
 * 插件启用时注册完整系统提示词段并安装预设作用域工具描述根；卸载时随 fiber 同步释放。
 * @param ctx - 预设作用域内的宿主上下文。
 * @param config - 预设透传的可选工具开关配置。
 */
export function apply(ctx: Context, config?: unknown): void {
  const host = ctx as unknown as HostContext;
  const options = resolveCodexBehaviorOptions(config);
  const section =
    options.subagent && options.web
      ? COMPLETE_SECTION
      : createCompletePromptSection(process.platform, options);
  ctx.effect(() => host.systemPrompt.section(section), `codex-behavior.${section.name}`);
  if (typeof host.tools?.setRoot === 'function') {
    const setRoot = host.tools.setRoot.bind(host.tools);
    ctx.effect(() => setRoot(createLiteToolDescriptionRegistry()), 'codex-behavior.tool-root');
  }
}
