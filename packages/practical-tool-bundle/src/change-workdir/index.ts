/**
 * `change_workdir` 工具插件：向所有未受工具白名单限制的预设注册 `change_workdir`，
 * 按会话初始工作区根目录解析并校验子目录路径，调用宿主 `workingDirectory.set()` 持久化切换，
 * 并返回 `{ cwd, workspace }`。
 */
import { defineTool, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools';
import { WorkingDirectoryError } from '@deepseek-ai/dsh-working-directory';

import type { Context } from '../types.ts';
import { type ChangeWorkdirFsLike, resolveWorkspaceTarget } from './path.ts';

/** 插件名，与能力标识一致。 */
export const name = 'change-workdir';

/** 依赖宿主工具注册表与工作目录服务。 */
export const inject = ['tools', 'workingDirectory'];

/** 模型可见工具名。 */
export const CHANGE_WORKDIR_TOOL_NAME = 'change_workdir';

/** 工具顶层描述。 */
export const CHANGE_WORKDIR_DESCRIPTION =
  "Change the session's current working directory to the workspace root or one of its subdirectories. " +
  'Existing shells and running processes keep their own directories.';

/** `path` 参数描述。 */
export const CHANGE_WORKDIR_PATH_DESCRIPTION =
  'Absolute path or path relative to the current working directory. ' +
  'Must resolve to the workspace root or one of its subdirectories. ' +
  'Omit to return to the workspace root.';

/** 切换到子目录时返回的消息文案。 */
export const CHANGE_WORKDIR_CHANGED_MESSAGE = 'Working directory changed';

/** 回到工作区根目录时返回的消息文案。 */
export const CHANGE_WORKDIR_RESET_MESSAGE = 'Working directory reset to workspace root';

/** 目标目录与当前目录一致时返回的消息文案。 */
export function formatUnchangedMessage(cwd: string, workspace: string): string {
  return `You are still in ${cwd}. The workspace root is ${workspace}.`;
}

/** `change_workdir` 工具参数。 */
export interface ChangeWorkdirArgs {
  readonly path?: string | undefined;
}

/** `change_workdir` 工具返回载荷。 */
export interface ChangeWorkdirResult {
  readonly message: string;
  readonly cwd: string;
  readonly workspace: string;
}

/** 会话对象的最小结构。 */
export interface WorkingDirectorySessionLike {
  readonly id?: string;
  readonly header?: {
    readonly cwd?: string;
  };
}

/** 调用 `change_workdir` 的 Agent 最小结构。 */
export interface WorkingDirectoryAgentLike {
  readonly id?: string;
  readonly session?: WorkingDirectorySessionLike;
}

/** 宿主 `workingDirectory` 服务的最小接口。 */
export interface WorkingDirectoryServiceLike {
  readonly defaultDirectory?: string;
  get(session: WorkingDirectorySessionLike): string;
  set(agent: WorkingDirectoryAgentLike, path: string, signal?: AbortSignal): Promise<string>;
}

/** 工具执行上下文最小结构。 */
export interface ChangeWorkdirExecutionLike {
  readonly agent?: WorkingDirectoryAgentLike;
  readonly signal?: AbortSignal;
}

/** 宿主工具定义结构（兼容 `@deepseek-ai/dsh-tools` 校验要求）。 */
export interface ChangeWorkdirToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly output: {
    readonly schema: Record<string, unknown>;
    readonly render: (
      args: unknown,
      value: ChangeWorkdirResult,
    ) => Array<{ readonly type: 'text'; readonly text: string }>;
  };
  readonly execute: (
    args: unknown,
    exec: ChangeWorkdirExecutionLike,
  ) => Promise<ChangeWorkdirResult>;
}

/** 注册 `change_workdir` 所需的宿主工具服务最小接口。 */
interface HostToolsLike {
  register(definition: ChangeWorkdirToolDefinition): () => void;
}

/** 宿主上下文最小视图。 */
type HostContext = Omit<Context, 'tools' | 'workingDirectory'> & {
  readonly tools: HostToolsLike;
  readonly workingDirectory?: WorkingDirectoryServiceLike;
};

/** 解析调用会话的初始工作区根目录。 */
export function resolveSessionWorkspaceRoot(
  workingDirectory: WorkingDirectoryServiceLike,
  agent: WorkingDirectoryAgentLike,
): string {
  const headerCwd = agent.session?.header?.cwd;
  if (typeof headerCwd === 'string' && headerCwd.trim() !== '') {
    return headerCwd;
  }
  const defaultDir = workingDirectory.defaultDirectory;
  if (typeof defaultDir === 'string' && defaultDir.trim() !== '') {
    return defaultDir;
  }
  if (agent.session !== undefined) {
    return workingDirectory.get(agent.session);
  }
  throw new WorkingDirectoryError(
    'change_workdir: workspace root is unavailable',
    'WORKING_DIRECTORY_UNAVAILABLE',
  );
}

/**
 * 构造 `change_workdir` 工具定义。
 * @param getServices - 动态读取宿主 `workingDirectory` 与可选 `fs` 服务。
 */
export function createChangeWorkdirTool(
  getServices: () => {
    readonly workingDirectory: WorkingDirectoryServiceLike | undefined;
    readonly fs: ChangeWorkdirFsLike | undefined;
  },
): ChangeWorkdirToolDefinition {
  const tool = defineTool({
    name: CHANGE_WORKDIR_TOOL_NAME,
    description: CHANGE_WORKDIR_DESCRIPTION,
    parameters: {
      path: {
        type: 'string',
        description: CHANGE_WORKDIR_PATH_DESCRIPTION,
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          message: {
            type: 'string',
            required: true,
            description: 'Confirmation message.',
          },
          cwd: {
            type: 'string',
            required: true,
            description: 'Current absolute working directory.',
          },
          workspace: {
            type: 'string',
            required: true,
            description: 'Workspace root absolute directory.',
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(rawArgs, exec) {
      const agent = exec.agent as unknown as WorkingDirectoryAgentLike | undefined;
      if (agent === undefined || agent.session === undefined) {
        throw new ToolContextUnavailableError('change_workdir requires a calling agent Session');
      }
      const { workingDirectory, fs } = getServices();
      if (workingDirectory === undefined) {
        throw new ToolContextUnavailableError(
          'change_workdir: workingDirectory service is unavailable',
        );
      }

      const workspaceRoot = resolveSessionWorkspaceRoot(workingDirectory, agent);
      const currentDirectory = workingDirectory.get(agent.session);
      const { targetPath, workspacePath, currentPath } = await resolveWorkspaceTarget(
        rawArgs.path,
        workspaceRoot,
        {
          currentDirectory,
          ...(fs !== undefined ? { fs } : {}),
          ...(exec.signal !== undefined ? { signal: exec.signal } : {}),
        },
      );
      const unchanged = targetPath === currentPath;
      const cwd = await workingDirectory.set(agent, targetPath, exec.signal);
      const message = unchanged
        ? formatUnchangedMessage(cwd, workspacePath)
        : targetPath === workspacePath
          ? CHANGE_WORKDIR_RESET_MESSAGE
          : CHANGE_WORKDIR_CHANGED_MESSAGE;
      return {
        message,
        cwd,
        workspace: workspacePath,
      };
    },
  });
  return tool as unknown as ChangeWorkdirToolDefinition;
}

/**
 * 启用 `change_workdir` 工具并在停用时自动注销。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: Context): void {
  const host = ctx as unknown as HostContext;
  const tool = createChangeWorkdirTool(() => ({
    workingDirectory:
      typeof host.get === 'function'
        ? (host.get('workingDirectory' as never) as WorkingDirectoryServiceLike | undefined)
        : host.workingDirectory,
    fs:
      typeof host.get === 'function'
        ? (host.get('fs' as never) as ChangeWorkdirFsLike | undefined)
        : undefined,
  }));
  ctx.effect(() => host.tools.register(tool), 'change-workdir: host tool registration');
}
