/**
 * 后台任务等待规则与 `job_output` 精简常量。
 * 统一导出替换提示词、宿主段名、后台任务工具名、移除参数与精简描述。
 */

/** 等待规则，替换宿主 `tool:jobs` 段的文本。 */
export const JOB_WAIT_RULE = `## Background jobs

- For a fixed delay, run one background \`sleep\` for the full duration and end the turn.
- When the next step depends on a slow command, or when waiting on a condition checkable from the shell, run one background command and end the turn.
- Ensure every background command has a stop condition, or start a background \`sleep\` to wake the session and check on it.
- When a background job finishes, its output is injected into the session. Keep working on independent steps while background jobs run.
- Track every background job id you start. Before giving a final answer, wait for every still-relevant job to finish and cancel unneeded jobs with \`job_kill\`.`;

/** 宿主自带的段名，替换按该名称定位并保留原名。 */
export const HOST_SECTION_NAME = 'tool:jobs';

/** 三个后台任务工具：任一可见即视为该会话可用后台任务。 */
export const JOB_TOOL_NAMES = ['job_output', 'job_list', 'job_kill'] as const;

/** 需要裁剪等待参数并改写描述的目标工具名。 */
export const JOB_OUTPUT_TOOL_NAME = 'job_output';

/** 从 `job_output` Schema 与执行入参中移除的阻塞等待参数名。 */
export const REMOVED_JOB_OUTPUT_PARAMETERS = ['wait', 'timeout_ms'] as const;

/** 替换后的 `job_output` 顶层描述，与 `JOB_WAIT_RULE` 成对去重。 */
export const JOB_OUTPUT_DESCRIPTION =
  'Read a background job: latest output since the previous read for stream jobs, or the result of a finished job.';
