// 真机测试 mock 内联指令解析与响应规划纯函数库。关键导出：plain、isToolResultMessage、parseMockDirective、planMockResponse、hasInlineDirectiveTurn。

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

/** 单条用户消息内联指令解析结果。 */
export type ParsedMockDirective =
  | { kind: 'text'; text: string }
  | { kind: 'tool-calls'; calls: readonly MockToolCallPlan[] }
  | { kind: 'error'; message: string };

/** 规划后的下一个 turn 响应计划。 */
export type MockResponsePlan =
  | { kind: 'text'; text: string }
  | { kind: 'tool-calls'; calls: readonly MockToolCallPlan[] };

/** 响应规划入参。 */
export interface PlanMockResponseOptions {
  messages: readonly MockMessage[];
  tools?: readonly MockToolSpec[] | undefined;
}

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
function parseToolDirectives(text: string): ParsedMockDirective {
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

/** 解析单条用户消息开头的内联控制指令（普通消息返回 null）。 */
export function parseMockDirective(text: string): ParsedMockDirective | null {
  const textMatch = /^\s*MOCK_TEXT:/.exec(text);
  if (textMatch) {
    const body = text.slice(textMatch[0].length);
    if (!body.trim()) {
      return { kind: 'error', message: 'mock：MOCK_TEXT 缺少文本内容' };
    }
    return { kind: 'text', text: body };
  }
  if (/^\s*MOCK_TOOL:/.test(text)) {
    return parseToolDirectives(text);
  }
  return null;
}

/** 根据当前回合消息与可用工具列表规划下一个 turn 的 mock 响应。 */
export function planMockResponse(options: PlanMockResponseOptions): MockResponsePlan {
  const { messages, tools = [] } = options;
  const lastAssistant = messages.map((m) => m.role).lastIndexOf('assistant');
  const tail = messages.slice(lastAssistant + 1);

  const toolResultMessages = tail.filter(isToolResultMessage);
  if (toolResultMessages.length > 0) {
    return { kind: 'text', text: `mock：工具返回 ${plain(toolResultMessages)}` };
  }

  const availableTools = new Set(
    tools.map((t) => t.name).filter((name): name is string => typeof name === 'string' && !!name),
  );

  // 宿主会在用户消息后追加运行时上下文，按单条 user 消息倒序匹配指令避免上下文混入
  const userMessages = tail.filter((m) => m.role === 'user');
  for (let i = userMessages.length - 1; i >= 0; i -= 1) {
    const parsed = parseMockDirective(plain([userMessages[i]]));
    if (!parsed) continue;
    if (parsed.kind === 'text') return { kind: 'text', text: parsed.text };
    if (parsed.kind === 'error') return { kind: 'text', text: parsed.message };
    const missing = [
      ...new Set(parsed.calls.map((c) => c.name).filter((name) => !availableTools.has(name))),
    ];
    if (missing.length > 0) {
      return { kind: 'text', text: `mock：工具不可用 (${missing.join(', ')})` };
    }
    return { kind: 'tool-calls', calls: parsed.calls };
  }

  return { kind: 'text', text: 'mock：已收到' };
}

/** 判断当前回合是否由内联指令发起，用于与既有 RDT 触发标记回合区分。 */
export function hasInlineDirectiveTurn(messages: readonly MockMessage[]): boolean {
  const lastAssistant = messages.map((m) => m.role).lastIndexOf('assistant');
  if (lastAssistant < 0) {
    return messages.some(
      (message) => message.role === 'user' && parseMockDirective(plain([message])) !== null,
    );
  }
  const trailingUsers = messages.slice(lastAssistant + 1).filter((m) => m.role === 'user');
  if (trailingUsers.length > 0) {
    return trailingUsers.some((message) => parseMockDirective(plain([message])) !== null);
  }
  const previousAssistant = messages
    .slice(0, lastAssistant)
    .map((m) => m.role)
    .lastIndexOf('assistant');
  for (let i = previousAssistant + 1; i < lastAssistant; i += 1) {
    const message = messages[i];
    if (message?.role === 'user' && parseMockDirective(plain([message])) !== null) return true;
  }
  return false;
}
