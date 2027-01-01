// 真机测试 mock 内联指令解析、构造与响应规划纯函数库。关键导出：plain、isToolResultMessage、parseMockDirective、planMockResponse、hasInlineDirectiveTurn、formatMockText、formatMockToolCall、formatMockError、formatMockStep、formatMockTurn。

/** 消息内容块最小结构。 */
export interface MockContentBlock {
  type?: string;
  text?: string;
  name?: string;
  content?: readonly MockContentBlock[];
}

/** 消息最小结构。 */
export interface MockMessage {
  role?: string;
  content?: readonly MockContentBlock[];
}

/** 请求工具声明最小结构。 */
export interface MockToolSpec {
  name?: string;
}

/** 单个计划发出的工具调用。 */
export interface MockToolCallPlan {
  name: string;
  arguments: string;
}

/** 构造工具调用指令的输入。 */
export interface MockToolCallInput {
  readonly name: string;
  readonly args?: Record<string, unknown>;
}

/** 单步可执行计划。 */
export type ParsedMockStep =
  | { kind: 'text'; text: string }
  | { kind: 'tool-calls'; calls: readonly MockToolCallPlan[] }
  | { kind: 'finish-error'; message: string };

/** 构造单步指令的输入。 */
export type MockStepInput =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'tool-calls'; readonly calls: readonly MockToolCallInput[] }
  | { readonly kind: 'finish-error'; readonly message: string };

/** 单条用户消息内联指令解析结果。 */
export type ParsedMockDirective =
  | ParsedMockStep
  | { kind: 'steps'; steps: readonly ParsedMockStep[] }
  | { kind: 'error'; message: string };

/** 规划后的下一个模型步响应计划。 */
export type MockResponsePlan =
  | { kind: 'text'; text: string }
  | { kind: 'tool-calls'; calls: readonly MockToolCallPlan[] }
  | { kind: 'finish-error'; message: string };

/** 响应规划入参。 */
export interface PlanMockResponseOptions {
  messages: readonly MockMessage[];
  tools?: readonly MockToolSpec[] | undefined;
}

/** 独占行步骤分隔符。 */
export const MOCK_STEP_SEPARATOR = 'MOCK_STEP';

/** 提取消息内容块中的全部文本，包含嵌套 tool-result 文本。 */
function blockTexts(content: readonly MockContentBlock[] | undefined): string[] {
  return (content ?? []).flatMap((b) =>
    b.type === 'text' ? [b.text ?? ''] : b.type === 'tool-result' ? blockTexts(b.content) : [],
  );
}

/** 将消息列表拼接为纯文本。 */
export function plain(messages: readonly (MockMessage | null | undefined)[]): string {
  return messages
    .filter((m): m is MockMessage => Boolean(m))
    .flatMap((m) => blockTexts(m.content))
    .join('\n');
}

/** 判断消息是否为宿主回传的工具结果消息。 */
export function isToolResultMessage(message: MockMessage | null | undefined): boolean {
  if (!message) return false;
  return (
    message.role === 'tool' || (message.content ?? []).some((block) => block.type === 'tool-result')
  );
}

/** 解析单段或多段以行首 MOCK_TOOL: 开头的工具调用指令。 */
function parseToolDirectives(
  text: string,
): { kind: 'tool-calls'; calls: readonly MockToolCallPlan[] } | { kind: 'error'; message: string } {
  const segments: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const startMatch = /^\s*MOCK_TOOL:/.exec(line);
    if (startMatch) {
      segments.push(line.slice(startMatch[0].length));
    } else if (segments.length > 0) {
      segments[segments.length - 1] = `${segments[segments.length - 1]}\n${line}`;
    }
  }

  const calls: MockToolCallPlan[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const scope = segments.length > 1 ? `第 ${i + 1} 条` : '';
    const body = (segments[i] ?? '').trim();
    if (!body) {
      return { kind: 'error', message: `mock：无效的 MOCK_TOOL 指令（${scope}缺少工具名）` };
    }
    const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(body);
    const toolName = match?.[1] ?? '';
    const rawArgs = (match?.[2] ?? '').trim();
    if (!toolName) {
      return { kind: 'error', message: `mock：无效的 MOCK_TOOL 指令（${scope}缺少工具名）` };
    }
    if (!rawArgs) {
      calls.push({ name: toolName, arguments: '{}' });
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawArgs);
    } catch {
      return {
        kind: 'error',
        message: `mock：无效的 MOCK_TOOL 参数（${scope}工具 ${toolName} JSON 解析失败）`,
      };
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {
        kind: 'error',
        message: `mock：无效的 MOCK_TOOL 参数（${scope}工具 ${toolName} 参数必须为 JSON 对象）`,
      };
    }
    calls.push({ name: toolName, arguments: JSON.stringify(parsed) });
  }

  return { kind: 'tool-calls', calls };
}

/** 解析单个步骤片段；未命中指令前缀返回 null。 */
function parseSingleStep(text: string): ParsedMockStep | { kind: 'error'; message: string } | null {
  const textMatch = /^\s*MOCK_TEXT:/.exec(text);
  if (textMatch) {
    const body = text.slice(textMatch[0].length);
    if (!body.trim()) {
      return { kind: 'error', message: 'mock：MOCK_TEXT 缺少文本内容' };
    }
    return { kind: 'text', text: body };
  }
  const errorMatch = /^\s*MOCK_ERROR:/.exec(text);
  if (errorMatch) {
    const body = text.slice(errorMatch[0].length).trim();
    if (!body) {
      return { kind: 'error', message: 'mock：MOCK_ERROR 缺少错误消息' };
    }
    return { kind: 'finish-error', message: body };
  }
  if (/^\s*MOCK_TOOL:/.test(text)) {
    return parseToolDirectives(text);
  }
  return null;
}

/** 按独占行 MOCK_STEP 将指令文本拆分为多个步骤块。 */
function splitStepBlocks(text: string): string[] {
  const blocks: string[][] = [[]];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === MOCK_STEP_SEPARATOR) {
      blocks.push([]);
    } else {
      blocks[blocks.length - 1]?.push(line);
    }
  }
  return blocks.map((lines) => lines.join('\n'));
}

/** 解析单条用户消息开头的内联控制指令（普通消息返回 null）。 */
export function parseMockDirective(text: string): ParsedMockDirective | null {
  if (!/^\s*(?:MOCK_TEXT:|MOCK_TOOL:|MOCK_ERROR:)/.test(text)) {
    return null;
  }
  const blocks = splitStepBlocks(text);
  if (blocks.length === 1) {
    return parseSingleStep(blocks[0] ?? '');
  }

  const steps: ParsedMockStep[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i] ?? '';
    if (!block.trim()) {
      return { kind: 'error', message: `mock：第 ${i + 1} 步缺少有效指令` };
    }
    const parsed = parseSingleStep(block);
    if (!parsed) {
      return { kind: 'error', message: `mock：第 ${i + 1} 步缺少有效指令前缀` };
    }
    if (parsed.kind === 'error') {
      return { kind: 'error', message: `mock：第 ${i + 1} 步指令无效（${parsed.message}）` };
    }
    steps.push(parsed);
  }
  return { kind: 'steps', steps };
}

/** 构造定向文本指令。 */
export function formatMockText(text: string): string {
  if (!text.trim()) throw new Error('MOCK_TEXT 文本不能为空');
  return `MOCK_TEXT:${text}`;
}

/** 构造单条工具调用指令。 */
export function formatMockToolCall(name: string, args: Record<string, unknown> = {}): string {
  const trimmed = name.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    throw new Error(`无效工具名：${JSON.stringify(name)}`);
  }
  return `MOCK_TOOL:${trimmed} ${JSON.stringify(args)}`;
}

/** 构造强制错误指令。 */
export function formatMockError(message: string): string {
  const trimmed = message.trim();
  if (!trimmed) throw new Error('MOCK_ERROR 消息不能为空');
  return `MOCK_ERROR:${trimmed}`;
}

/** 构造单个步骤指令（支持定向文本、单/多工具并行与强制错误）。 */
export function formatMockStep(step: MockStepInput): string {
  if (step.kind === 'text') return formatMockText(step.text);
  if (step.kind === 'finish-error') return formatMockError(step.message);
  if (step.calls.length === 0) throw new Error('工具调用步骤至少需要一条工具调用');
  return step.calls.map((call) => formatMockToolCall(call.name, call.args)).join('\n');
}

/** 构造单 turn 连续多 step 内联指令。 */
export function formatMockTurn(steps: readonly MockStepInput[]): string {
  if (steps.length === 0) throw new Error('多步指令至少需要一个步骤');
  return steps.map((step) => formatMockStep(step)).join(`\n${MOCK_STEP_SEPARATOR}\n`);
}

/**
 * 定位当前 turn 的起始消息下标：
 * 倒序扫描时，后方紧跟 tool-result 的 assistant 属于当前 turn 的前一个 step；
 * 后方无 tool-result 的 assistant 标志上一 turn 结束，其下一条为当前 turn 起点。
 */
function findCurrentTurnStart(messages: readonly MockMessage[]): number {
  let sawToolResult = false;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (isToolResultMessage(message)) {
      sawToolResult = true;
      continue;
    }
    if (message?.role === 'assistant') {
      if (sawToolResult) {
        sawToolResult = false;
        continue;
      }
      return i + 1;
    }
  }
  return 0;
}

/** 在当前 turn 首个 assistant 之前的用户消息中倒序查找内联指令。 */
function findTurnDirective(turnMessages: readonly MockMessage[]): ParsedMockDirective | null {
  const firstAssistant = turnMessages.findIndex((m) => m.role === 'assistant');
  const initialUsers = (
    firstAssistant < 0 ? turnMessages : turnMessages.slice(0, firstAssistant)
  ).filter((m) => m.role === 'user');
  for (let i = initialUsers.length - 1; i >= 0; i -= 1) {
    const parsed = parseMockDirective(plain([initialUsers[i]]));
    if (parsed !== null) return parsed;
  }
  return null;
}

/** 将单个已解析步骤结合当前可用工具规划为最终响应。 */
function planStep(step: ParsedMockStep, availableTools: ReadonlySet<string>): MockResponsePlan {
  if (step.kind === 'text') return { kind: 'text', text: step.text };
  if (step.kind === 'finish-error') return { kind: 'finish-error', message: step.message };
  const missing = [
    ...new Set(step.calls.map((c) => c.name).filter((name) => !availableTools.has(name))),
  ];
  if (missing.length > 0) {
    return { kind: 'text', text: `mock：工具不可用 (${missing.join(', ')})` };
  }
  return { kind: 'tool-calls', calls: step.calls };
}

/** 根据当前回合消息与可用工具列表规划下一个模型步的 mock 响应。 */
export function planMockResponse(options: PlanMockResponseOptions): MockResponsePlan {
  const { messages, tools = [] } = options;
  const turnStart = findCurrentTurnStart(messages);
  const turnMessages = messages.slice(turnStart);
  const lastAssistant = messages.map((m) => m.role).lastIndexOf('assistant');
  const latestTail = messages.slice(lastAssistant + 1);
  const latestToolResults = latestTail.filter(isToolResultMessage);

  const availableTools = new Set(
    tools.map((t) => t.name).filter((name): name is string => typeof name === 'string' && !!name),
  );

  const directive = findTurnDirective(turnMessages);
  if (directive !== null) {
    if (directive.kind === 'error') {
      return { kind: 'text', text: directive.message };
    }
    const steps: readonly ParsedMockStep[] =
      directive.kind === 'steps' ? directive.steps : [directive];
    const stepIndex = turnMessages.filter((m) => m.role === 'assistant').length;
    const currentStep = steps[stepIndex];
    if (currentStep !== undefined) {
      return planStep(currentStep, availableTools);
    }
    if (latestToolResults.length > 0) {
      return { kind: 'text', text: `mock：工具返回 ${plain(latestToolResults)}` };
    }
    return { kind: 'text', text: 'mock：已收到' };
  }

  if (latestToolResults.length > 0) {
    return { kind: 'text', text: `mock：工具返回 ${plain(latestToolResults)}` };
  }
  return { kind: 'text', text: 'mock：已收到' };
}

/** 判断当前回合是否由内联指令发起，用于与既有 RDT 触发标记回合区分。 */
export function hasInlineDirectiveTurn(messages: readonly MockMessage[]): boolean {
  const turnStart = findCurrentTurnStart(messages);
  return findTurnDirective(messages.slice(turnStart)) !== null;
}
