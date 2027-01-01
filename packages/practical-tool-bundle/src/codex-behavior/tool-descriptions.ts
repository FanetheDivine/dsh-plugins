/**
 * 简洁模式工具描述覆写表：仅覆写 7 个核心文件与 shell 工具的顶层 `description`。
 * 采用简洁肯定短句与正向场景示例，其余官方与全局工具返回 `undefined` 原样透传。
 */

import { isRecord } from '../utils.ts';

/** 描述解析所需的最小工具定义视图。 */
export interface ToolDescriptionTarget {
  readonly name: string;
  readonly description?: unknown;
  readonly parameters?: unknown;
}

/** 识别 Windows Git Bash 工具描述的正则。 */
const GIT_BASH_DESCRIPTION_PATTERN = /Git Bash|MSYS_NO_PATHCONV|MSYS2/i;

/** 覆写表覆盖的 7 个核心文件与 shell 工具名。 */
export const LITE_TOOL_DESCRIPTION_NAMES = [
  'bash',
  'pwsh',
  'read',
  'edit',
  'write',
  'glob',
  'grep',
] as const;

/** 受覆写的工具名联合类型。 */
export type LiteToolDescriptionName = (typeof LITE_TOOL_DESCRIPTION_NAMES)[number];

/** 工具选择路由表使用的 shell 命令名。 */
interface ShellFileCommands {
  readonly read: string;
  readonly search: string;
  readonly find: string;
  readonly edit: string;
  readonly write: string;
  readonly list: string;
}

/** `bash` 的命令名。 */
const BASH_FILE_COMMANDS: ShellFileCommands = {
  read: '`cat`, `head`, `tail`, and `sed -n`',
  search: 'shell `grep` and `rg`',
  find: '`find`',
  edit: '`sed -i`',
  write: '`echo` redirection and heredocs',
  list: '`ls`',
};

/** `pwsh` 的命令名。 */
const PWSH_FILE_COMMANDS: ShellFileCommands = {
  read: '`Get-Content`',
  search: '`Select-String` and `rg`',
  find: '`Get-ChildItem -Recurse`',
  edit: '`-replace` pipelines',
  write: '`Set-Content` and `Out-File`',
  list: '`Get-ChildItem`',
};

/** 按 shell 的命令名生成工具选择路由表。 */
function buildShellToolSelectionGuide(commands: ShellFileCommands): string {
  return (
    'Tool selection guide:\n' +
    'Use this tool for commands that need a shell: builds, tests, git, package managers, project CLIs, scripts, and multi-file or programmatic batch transforms.\n' +
    'Use the dedicated tools for file operations on every path, including dependencies and directories outside the workspace:\n' +
    `- Read files: \`read\` in place of ${commands.read}\n` +
    `- Search file contents: \`grep\` in place of ${commands.search}\n` +
    `- Find files by path: \`glob\` in place of ${commands.find}\n` +
    `- Edit existing files: \`edit\` in place of ${commands.edit}\n` +
    `- Create or fully replace files: \`write\` in place of ${commands.write}\n` +
    `Listing a directory with ${commands.list} and filtering command output in a pipeline are fine here.\n` +
    'Issue multiple `read`, `edit`, `glob`, or `grep` calls in parallel in one turn when working across multiple independent files.'
  );
}

/**
 * 判断底层工具的参数 Schema 中是否保留指定参数名。
 * @param parameters - 工具定义中的 `parameters` 对象。
 * @param key - 待检测的参数名。
 */
export function hasParameter(parameters: unknown, key: string): boolean {
  if (!isRecord(parameters) || !isRecord(parameters.properties)) return false;
  return Object.hasOwn(parameters.properties, key);
}

/**
 * 判断 `bash` 工具当前是否运行在 Windows Git Bash 环境。
 * @param tool - 底层工具定义。
 */
export function isGitBashTool(tool: ToolDescriptionTarget): boolean {
  return (
    typeof tool.description === 'string' && GIT_BASH_DESCRIPTION_PATTERN.test(tool.description)
  );
}

/** 按当前运行环境与有效参数构造 `bash` 工具的简洁模式描述。 */
function buildBashDescription(tool: ToolDescriptionTarget): string {
  const gitBash = isGitBashTool(tool);
  const withWorkdir = hasParameter(tool.parameters, 'workdir');
  const withDescription = hasParameter(tool.parameters, 'description');

  const header = gitBash
    ? 'Execute a shell command in local Windows Git Bash using MSYS2 and return its stdout and stderr.'
    : 'Execute a shell command and return its stdout and stderr.';

  const runtimeNotes: string[] = [];
  if (gitBash) {
    runtimeNotes.push('Each call runs in a fresh Git Bash process.');
    if (withWorkdir) {
      runtimeNotes.push(
        'Pass a native Windows path like `C:\\...` to `workdir` to run in a specific directory.',
      );
    }
    runtimeNotes.push(
      'Git Bash parses the entire command string via `-c`; quote and escape arguments carefully.',
    );
    runtimeNotes.push('`MSYS_NO_PATHCONV=1` disables MSYS automatic path conversion.');
    runtimeNotes.push(
      'Leading-slash flags like `/c` or `/api/v1` pass verbatim. Windows native executables take relative paths or native Windows paths like `C:/...` or `C:\\...`. Quote paths containing spaces.',
    );
  } else {
    runtimeNotes.push('Each call runs in a fresh shell process.');
    if (withWorkdir) {
      runtimeNotes.push('Pass `workdir` to run in a specific directory.');
    }
    runtimeNotes.push(
      'The shell parses the entire command string; quote and escape arguments carefully.',
    );
  }
  runtimeNotes.push(
    'Managed `$DSH_*` variables expose current harness environment facts. Long output truncates to its tail and saves the full output to a reported file path when available.',
  );
  if (withDescription) {
    runtimeNotes.push('Provide `description` before `command` in the arguments.');
  }

  return `${header}\n\n${buildShellToolSelectionGuide(BASH_FILE_COMMANDS)}\n\n${runtimeNotes.join(' ')}`;
}

/** 按当前有效参数构造 `pwsh` 工具的简洁模式描述。 */
function buildPwshDescription(tool: ToolDescriptionTarget): string {
  const withWorkdir = hasParameter(tool.parameters, 'workdir');
  const withDescription = hasParameter(tool.parameters, 'description');

  const header = 'Execute a shell command in PowerShell and return its stdout and stderr.';
  const runtimeNotes: string[] = ['Each call runs in a fresh PowerShell process.'];
  if (withWorkdir) {
    runtimeNotes.push('Pass `workdir` to run in a specific directory.');
  }
  runtimeNotes.push(
    'Managed `$DSH_*` variables expose current harness environment facts. Long output truncates to its tail and saves the full output to a reported file path when available.',
  );
  if (withDescription) {
    runtimeNotes.push('Provide `description` before `command` in the arguments.');
  }

  return `${header}\n\n${buildShellToolSelectionGuide(PWSH_FILE_COMMANDS)}\n\n${runtimeNotes.join(' ')}`;
}

/** 5 个核心文件与搜索工具的静态正向描述表。 */
const STATIC_TOOL_DESCRIPTIONS: Readonly<Record<string, string>> = {
  read:
    'Read a UTF-8 text file with 1-based line numbers. Each call returns up to 1000 lines by default and caps output at 50 KiB. ' +
    'Use `read` to inspect source code, configs, and logs. Pass `offset` and `limit` to page through large files, and issue parallel `read` calls across multiple independent files.',
  edit:
    'Edit an existing UTF-8 text file by replacing exact literal text. Use `edit` for targeted code and config changes. ' +
    'Strip line-number prefixes from `read` output and match indentation and whitespace exactly. ' +
    'By default, `replace_all` is false and `old_string` must match once. When multiple matches exist, include more surrounding context or set `replace_all: true`.',
  write:
    'Create a new UTF-8 text file or fully replace an existing one. Use `write` for new files and whole-file rewrites. Use `edit` for partial changes to existing files.',
  glob:
    'Find files matching a glob pattern, including hidden and ignored files, sorted by modification time. Each call returns up to 100 paths and saves overflow to a reported file. ' +
    'Use `glob` to locate files by name or path pattern such as `**/*.ts` or `src/**/*.test.ts`. Patterns without `/` match basenames at any depth.',
  grep:
    'Search file contents using ripgrep regex syntax and return matching lines with line numbers grouped by file. Each call returns up to 250 matches and saves overflow to a reported file. ' +
    'Use `grep` to locate symbols, strings, or patterns across the workspace. Narrow files with `include` such as `*.ts`, and follow up with `read` for surrounding context.',
};

/**
 * 解析目标工具在简洁模式下的定制顶层 `description`。
 * 仅覆盖 7 个核心文件与 shell 工具；其余工具返回 `undefined` 原样透传。
 * @param tool - 底层工具定义。
 */
export function resolveLiteToolDescription(tool: ToolDescriptionTarget): string | undefined {
  if (tool.name === 'bash') return buildBashDescription(tool);
  if (tool.name === 'pwsh') return buildPwshDescription(tool);
  return STATIC_TOOL_DESCRIPTIONS[tool.name];
}
