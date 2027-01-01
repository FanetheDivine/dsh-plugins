/**
 * 宿主 shell 插件的运行时解析：从运行中的 DSH 安装加载 `@deepseek-ai/dsh-bash-local`
 * 与 `@deepseek-ai/dsh-tool-bash`，并构造绑定到本机 Git Bash 的执行器插件。
 * 解析失败返回 undefined，由调用方降级为告警并保持 `pwsh`。
 */

import { type HostPluginLike, hostPluginOf, importFromInstall } from '../host-modules.ts';
import { createGitBashExecutor, type LocalBashExecutorCtor } from './executor.ts';

/** 宿主 bash 工具包名。 */
export const HOST_BASH_TOOL = '@deepseek-ai/dsh-tool-bash';

/** 宿主本地 bash 执行器包名。 */
export const HOST_BASH_LOCAL = '@deepseek-ai/dsh-bash-local';

/** Cordis 插件：带 `apply` 的模块命名空间，或类插件构造函数。 */
export type PluginLike = HostPluginLike;

/** 替换一个会话所需的两个插件。 */
export interface ShellPlugins {
  /** 提供 `shell` 服务的 Git Bash 执行器类插件。 */
  readonly executor: PluginLike;
  /** 注册 `bash` 工具的宿主插件。 */
  readonly toolBash: PluginLike;
}

/**
 * 把模块整理成 Cordis 能挂载的插件对象。
 * @param module - 动态导入的模块命名空间。
 * @returns 函数插件本身或它的默认导出；都不是时返回 undefined。
 */
export function pluginOf(module: unknown): PluginLike | undefined {
  return hostPluginOf(module);
}

/** 从 `@deepseek-ai/dsh-bash-local` 模块命名空间提取 `LocalBashExecutor` 构造器。 */
export function localBashExecutorOf(module: unknown): LocalBashExecutorCtor | undefined {
  if (typeof module !== 'object' || module === null) return undefined;
  const record = module as { LocalBashExecutor?: unknown; default?: unknown };
  if (typeof record.LocalBashExecutor === 'function') {
    return record.LocalBashExecutor as LocalBashExecutorCtor;
  }
  if (typeof record.default === 'function') {
    return record.default as LocalBashExecutorCtor;
  }
  return undefined;
}

/**
 * 加载宿主 `LocalBashExecutor` 与 `dsh-tool-bash`，组装绑定到本机 Git Bash 的插件对。
 * @param bashPath - 已验证的本机 Git Bash 路径。
 * @returns 两个插件；任一宿主包不可用时返回 undefined。
 */
export async function loadShellPlugins(bashPath: string): Promise<ShellPlugins | undefined> {
  const [bashLocalModule, toolBashModule] = await Promise.all([
    importFromInstall(HOST_BASH_LOCAL),
    importFromInstall(HOST_BASH_TOOL),
  ]);
  const LocalBashExecutor = localBashExecutorOf(bashLocalModule);
  const toolBash = pluginOf(toolBashModule);
  if (LocalBashExecutor === undefined || toolBash === undefined) return undefined;
  return {
    executor: createGitBashExecutor(LocalBashExecutor, bashPath),
    toolBash,
  };
}
