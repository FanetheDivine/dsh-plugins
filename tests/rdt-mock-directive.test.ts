// 真机测试 mock 内联指令纯逻辑单元测试：覆盖消息提取、工具结果判定、MOCK_TEXT 与单/多 MOCK_TOOL 及宿主上下文隔离。
import { describe, expect, it } from 'vitest';

import {
  formatMockError,
  formatMockStep,
  formatMockText,
  formatMockToolCall,
  formatMockTurn,
  hasInlineDirectiveTurn,
  isToolResultMessage,
  type MockMessage,
  parseMockDirective,
  plain,
  planMockResponse,
} from '../.agents/skills/real-device-test/scripts/mock-directive.ts';

/** 构造最小文本消息。 */
function msg(role: string, text: string): MockMessage {
  return { role, content: [{ type: 'text', text }] };
}

describe('plain 与 isToolResultMessage 基础消息辅助', () => {
  it('提取纯文本与嵌套 tool-result 文本并忽略 null/undefined', () => {
    expect(plain([])).toBe('');
    expect(
      plain([
        null,
        undefined,
        msg('user', 'hello'),
        {
          role: 'user',
          content: [
            { type: 'tool-result', content: [{ type: 'text', text: 'nested-result' }] },
            { type: 'text' },
          ],
        },
      ]),
    ).toBe('hello\nnested-result\n');
  });

  it('识别 role=tool 与嵌套 tool-result 块为工具结果消息', () => {
    expect(isToolResultMessage(null)).toBe(false);
    expect(isToolResultMessage(undefined)).toBe(false);
    expect(isToolResultMessage(msg('user', 'normal'))).toBe(false);
    expect(isToolResultMessage(msg('assistant', 'reply'))).toBe(false);
    expect(isToolResultMessage(msg('tool', 'ok'))).toBe(true);
    expect(
      isToolResultMessage({
        role: 'user',
        content: [{ type: 'tool-result', content: [{ type: 'text', text: 'ok' }] }],
      }),
    ).toBe(true);
  });
});

describe('MOCK_TEXT 内联文本指令解析与响应规划', () => {
  it('解析单行、多行保留换行缩进与前导空白的 MOCK_TEXT 指令', () => {
    expect(parseMockDirective('MOCK_TEXT:hello world')).toEqual({
      kind: 'text',
      text: 'hello world',
    });
    expect(parseMockDirective('  MOCK_TEXT:第一行\n  第二行缩进\n第三行')).toEqual({
      kind: 'text',
      text: '第一行\n  第二行缩进\n第三行',
    });
    expect(parseMockDirective('MOCK_TEXT:\nline1\nline2')).toEqual({
      kind: 'text',
      text: '\nline1\nline2',
    });
  });

  it('拒绝空或纯空白 MOCK_TEXT，并返回可读错误提示', () => {
    expect(parseMockDirective('MOCK_TEXT:')).toEqual({
      kind: 'error',
      message: 'mock：MOCK_TEXT 缺少文本内容',
    });
    expect(parseMockDirective('MOCK_TEXT:   \n\t  ')).toEqual({
      kind: 'error',
      message: 'mock：MOCK_TEXT 缺少文本内容',
    });
  });

  it('普通消息或正文中部提及 MOCK_TEXT 不误触发指令', () => {
    expect(parseMockDirective('请解释一下 MOCK_TEXT:hello 的用法')).toBeNull();
    expect(parseMockDirective('普通对话')).toBeNull();
  });

  it('planMockResponse 隔离宿主追加的运行时上下文 user 消息并仅作用于当前回合', () => {
    const firstTurn = planMockResponse({
      messages: [
        msg('user', 'MOCK_TEXT:第一行\n第二行'),
        msg('user', '<runtime-context>cwd=/tmp/ws</runtime-context>'),
      ],
    });
    expect(firstTurn).toEqual({ kind: 'text', text: '第一行\n第二行' });

    const nextTurn = planMockResponse({
      messages: [
        msg('user', 'MOCK_TEXT:第一行\n第二行'),
        msg('assistant', '第一行\n第二行'),
        msg('user', '下一轮普通消息'),
        msg('user', '<runtime-context>cwd=/tmp/ws</runtime-context>'),
      ],
    });
    expect(nextTurn).toEqual({ kind: 'text', text: 'mock：已收到' });
  });
});

describe('MOCK_TOOL 单工具与一次性多工具并行调用解析与规划', () => {
  it('解析单条 MOCK_TOOL：省略参数默认 {}、单行 JSON 对象与多行格式化 JSON 对象', () => {
    expect(parseMockDirective('MOCK_TOOL:demo_echo')).toEqual({
      kind: 'tool-calls',
      calls: [{ name: 'demo_echo', arguments: '{}' }],
    });

    expect(parseMockDirective('  MOCK_TOOL:demo_echo {"text":"inline","n":1}')).toEqual({
      kind: 'tool-calls',
      calls: [{ name: 'demo_echo', arguments: JSON.stringify({ text: 'inline', n: 1 }) }],
    });

    expect(
      parseMockDirective('MOCK_TOOL:demo_echo\n{\n  "text": "multiline",\n  "ok": true\n}'),
    ).toEqual({
      kind: 'tool-calls',
      calls: [{ name: 'demo_echo', arguments: JSON.stringify({ text: 'multiline', ok: true }) }],
    });
  });

  it('解析单条消息中连续多段 MOCK_TOOL（含段间空行与混合无参/多行 JSON）', () => {
    const input = [
      'MOCK_TOOL:demo_echo {"text":"first"}',
      '',
      'MOCK_TOOL:tool_empty',
      '  MOCK_TOOL:demo_echo',
      '{',
      '  "text": "third"',
      '}',
    ].join('\n');

    expect(parseMockDirective(input)).toEqual({
      kind: 'tool-calls',
      calls: [
        { name: 'demo_echo', arguments: JSON.stringify({ text: 'first' }) },
        { name: 'tool_empty', arguments: '{}' },
        { name: 'demo_echo', arguments: JSON.stringify({ text: 'third' }) },
      ],
    });
  });

  it('拒绝缺工具名、非法 JSON、非对象 JSON 及部分合法多段指令（原子拒绝）', () => {
    expect(parseMockDirective('MOCK_TOOL:')).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:   ')).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:demo_echo {bad json}')).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:demo_echo [1, 2]')).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:demo_echo null')).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:demo_echo 123')).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:demo_echo "str"')).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:demo_echo true')).toMatchObject({ kind: 'error' });

    const partialBad = 'MOCK_TOOL:demo_echo {"text":"ok"}\nMOCK_TOOL:demo_echo [1]';
    const parsedPartial = parseMockDirective(partialBad);
    expect(parsedPartial?.kind).toBe('error');
    if (parsedPartial?.kind === 'error') {
      expect(parsedPartial.message).toContain('第 2 条');
    }

    const trailingJunk = 'MOCK_TOOL:demo_echo {"text":"ok"}\nforgot_prefix {"text":"bad"}';
    expect(parseMockDirective(trailingJunk)).toMatchObject({ kind: 'error' });

    expect(parseMockDirective('讨论一下 MOCK_TOOL:demo_echo 的用法')).toBeNull();
  });

  it('planMockResponse 校验全部工具可用性并原子拒绝缺失工具', () => {
    expect(
      planMockResponse({
        messages: [
          msg('user', 'MOCK_TOOL:demo_echo {"text":"a"}\nMOCK_TOOL:second_tool {"k":2}'),
          msg('user', '<runtime-context />'),
        ],
        tools: [{ name: 'demo_echo' }, { name: 'second_tool' }],
      }),
    ).toEqual({
      kind: 'tool-calls',
      calls: [
        { name: 'demo_echo', arguments: JSON.stringify({ text: 'a' }) },
        { name: 'second_tool', arguments: JSON.stringify({ k: 2 }) },
      ],
    });

    expect(
      planMockResponse({
        messages: [msg('user', 'MOCK_TOOL:missing_tool {"a":1}')],
        tools: [{ name: 'demo_echo' }],
      }),
    ).toEqual({ kind: 'text', text: 'mock：工具不可用 (missing_tool)' });

    expect(
      planMockResponse({
        messages: [
          msg(
            'user',
            'MOCK_TOOL:demo_echo {"text":"a"}\nMOCK_TOOL:missing_a\nMOCK_TOOL:missing_b\nMOCK_TOOL:missing_a',
          ),
        ],
        tools: [{ name: 'demo_echo' }],
      }),
    ).toEqual({ kind: 'text', text: 'mock：工具不可用 (missing_a, missing_b)' });
  });

  it('本回合回传多条工具结果时优先汇总全部结果，不重复触发 MOCK_TOOL', () => {
    const plan = planMockResponse({
      messages: [
        msg('user', 'MOCK_TOOL:demo_echo {"text":"a"}\nMOCK_TOOL:demo_echo {"text":"b"}'),
        msg('assistant', ''),
        msg('tool', '[rdt] a'),
        msg('tool', '[rdt] b'),
      ],
      tools: [{ name: 'demo_echo' }],
    });
    expect(plan).toEqual({ kind: 'text', text: 'mock：工具返回 [rdt] a\n[rdt] b' });
  });
});

describe('hasInlineDirectiveTurn 与既有触发标记回合区分', () => {
  it('识别当前回合由内联指令发起，包括指令后的工具结果回合', () => {
    expect(hasInlineDirectiveTurn([msg('user', 'MOCK_TEXT:hi')])).toBe(true);
    expect(
      hasInlineDirectiveTurn([
        msg('user', 'MOCK_TOOL:read {"file_path":"README.md"}'),
        msg('user', '<runtime-context />'),
      ]),
    ).toBe(true);
    expect(
      hasInlineDirectiveTurn([
        msg('user', 'MOCK_TOOL:read {"file_path":"README.md"}'),
        msg('assistant', ''),
        msg('tool', 'content'),
      ]),
    ).toBe(true);
  });

  it('普通回合与既有 RDT 触发标记工具回合返回 false', () => {
    expect(hasInlineDirectiveTurn([msg('user', '普通消息')])).toBe(false);
    expect(
      hasInlineDirectiveTurn([
        msg('user', '[RDT_TOOL_STEP] 标准模式'),
        msg('assistant', ''),
        msg('tool', 'content'),
      ]),
    ).toBe(false);
    expect(
      hasInlineDirectiveTurn([
        msg('user', 'MOCK_TEXT:previous'),
        msg('assistant', 'previous'),
        msg('user', '[RDT_PARALLEL_SHELL] 标准模式'),
        msg('assistant', ''),
        msg('tool', 'content'),
      ]),
    ).toBe(false);
    expect(
      hasInlineDirectiveTurn([
        msg('user', 'MOCK_TEXT:previous'),
        msg('assistant', 'previous'),
        msg('user', '普通消息'),
      ]),
    ).toBe(false);
  });
});

describe('MOCK_STEP 单 turn 连续多 step、并行多工具与 MOCK_ERROR 编排', () => {
  it('解析含 MOCK_STEP 分隔的多步指令（含单步并行多工具、定向文本与 MOCK_ERROR）', () => {
    const script = [
      'MOCK_TOOL:mcp_manage {"command":"active","server":"demo"}',
      'MOCK_STEP',
      'MOCK_TOOL:mcp__demo__ping_mcp {"text":"a"}',
      'MOCK_TOOL:mcp__demo__ping_mcp {"text":"b"}',
      'MOCK_STEP',
      'MOCK_TEXT:全部完成',
    ].join('\n');

    expect(parseMockDirective(script)).toEqual({
      kind: 'steps',
      steps: [
        {
          kind: 'tool-calls',
          calls: [
            {
              name: 'mcp_manage',
              arguments: JSON.stringify({ command: 'active', server: 'demo' }),
            },
          ],
        },
        {
          kind: 'tool-calls',
          calls: [
            { name: 'mcp__demo__ping_mcp', arguments: JSON.stringify({ text: 'a' }) },
            { name: 'mcp__demo__ping_mcp', arguments: JSON.stringify({ text: 'b' }) },
          ],
        },
        { kind: 'text', text: '全部完成' },
      ],
    });

    expect(parseMockDirective('MOCK_ERROR:forced failure')).toEqual({
      kind: 'finish-error',
      message: 'forced failure',
    });
    expect(parseMockDirective('MOCK_ERROR:   ')).toMatchObject({ kind: 'error' });
  });

  it('拒绝空 step、首尾多余 MOCK_STEP 或任一步语法非法（原子报错）', () => {
    expect(parseMockDirective('MOCK_STEP\nMOCK_TOOL:demo_echo')).toBeNull();
    expect(parseMockDirective('MOCK_TOOL:demo_echo\nMOCK_STEP\n')).toMatchObject({ kind: 'error' });
    expect(
      parseMockDirective('MOCK_TOOL:demo_echo\nMOCK_STEP\n\nMOCK_STEP\nMOCK_TEXT:ok'),
    ).toMatchObject({ kind: 'error' });
    expect(parseMockDirective('MOCK_TOOL:demo_echo\nMOCK_STEP\n普通文本无指令前缀')).toMatchObject({
      kind: 'error',
    });
  });

  it('planMockResponse 在同一 turn 内按 step 推进，每步校验最新 tools 列表并在结束后汇总结果', () => {
    const directive = formatMockTurn([
      {
        kind: 'tool-calls',
        calls: [{ name: 'mcp_manage', args: { command: 'active', server: 'demo' } }],
      },
      {
        kind: 'tool-calls',
        calls: [
          { name: 'mcp__demo__ping_mcp', args: { text: 'first' } },
          { name: 'mcp__demo__ping_mcp', args: { text: 'second' } },
        ],
      },
    ]);

    // Step 0：此时仅 mcp_manage 可用
    const step0 = planMockResponse({
      messages: [msg('user', directive), msg('user', '<system-reminder>ctx</system-reminder>')],
      tools: [{ name: 'mcp_manage' }],
    });
    expect(step0).toEqual({
      kind: 'tool-calls',
      calls: [
        { name: 'mcp_manage', arguments: JSON.stringify({ command: 'active', server: 'demo' }) },
      ],
    });

    // Step 1：宿主执行 mcp_manage 后注入目录更新 user 消息，最新 tools 已出现 mcp__demo__ping_mcp
    const step1Messages: MockMessage[] = [
      msg('user', directive),
      msg('assistant', ''),
      msg('tool', 'activated demo'),
      msg('user', '<system-reminder>MCP catalog updated</system-reminder>'),
    ];
    expect(hasInlineDirectiveTurn(step1Messages)).toBe(true);
    const step1 = planMockResponse({
      messages: step1Messages,
      tools: [{ name: 'mcp_manage' }, { name: 'mcp__demo__ping_mcp' }],
    });
    expect(step1).toEqual({
      kind: 'tool-calls',
      calls: [
        { name: 'mcp__demo__ping_mcp', arguments: JSON.stringify({ text: 'first' }) },
        { name: 'mcp__demo__ping_mcp', arguments: JSON.stringify({ text: 'second' }) },
      ],
    });

    // Step 2：全部步骤已完成，汇总最近一步两条工具结果
    const step2Messages: MockMessage[] = [
      ...step1Messages,
      msg('assistant', ''),
      msg('tool', 'pong:first'),
      msg('tool', 'pong:second'),
    ];
    expect(hasInlineDirectiveTurn(step2Messages)).toBe(true);
    expect(
      planMockResponse({
        messages: step2Messages,
        tools: [{ name: 'mcp_manage' }, { name: 'mcp__demo__ping_mcp' }],
      }),
    ).toEqual({
      kind: 'text',
      text: 'mock：工具返回 pong:first\npong:second',
    });

    // 下一 turn 发送普通消息时不泄露上一 turn 的多步指令
    const nextTurnMessages: MockMessage[] = [
      ...step2Messages,
      msg('assistant', 'mock：工具返回 pong:first\npong:second'),
      msg('user', '普通消息'),
    ];
    expect(hasInlineDirectiveTurn(nextTurnMessages)).toBe(false);
    expect(planMockResponse({ messages: nextTurnMessages, tools: [] })).toEqual({
      kind: 'text',
      text: 'mock：已收到',
    });
  });

  it('后续 step 依赖工具缺失时原子拦截，MOCK_TEXT / MOCK_ERROR 提前结束本 turn', () => {
    const directive = formatMockTurn([
      { kind: 'tool-calls', calls: [{ name: 'step_one' }] },
      { kind: 'tool-calls', calls: [{ name: 'missing_in_step_two' }] },
    ]);
    expect(
      planMockResponse({
        messages: [msg('user', directive), msg('assistant', ''), msg('tool', 'ok')],
        tools: [{ name: 'step_one' }],
      }),
    ).toEqual({ kind: 'text', text: 'mock：工具不可用 (missing_in_step_two)' });

    const errorTurn = formatMockTurn([
      { kind: 'tool-calls', calls: [{ name: 'read', args: { file_path: 'README.md' } }] },
      { kind: 'finish-error', message: 'mock forced error' },
    ]);
    expect(
      planMockResponse({
        messages: [msg('user', errorTurn), msg('assistant', ''), msg('tool', 'content')],
        tools: [{ name: 'read' }],
      }),
    ).toEqual({ kind: 'finish-error', message: 'mock forced error' });

    const customFinalText = formatMockTurn([
      { kind: 'tool-calls', calls: [{ name: 'ping' }] },
      { kind: 'text', text: 'custom done' },
    ]);
    expect(
      planMockResponse({
        messages: [msg('user', customFinalText), msg('assistant', ''), msg('tool', 'pong')],
        tools: [{ name: 'ping' }],
      }),
    ).toEqual({ kind: 'text', text: 'custom done' });
  });

  it('formatMock* 构造器无损往返并拒绝空输入', () => {
    expect(formatMockText('hi')).toBe('MOCK_TEXT:hi');
    expect(formatMockError('boom')).toBe('MOCK_ERROR:boom');
    expect(formatMockToolCall('workspace_list')).toBe('MOCK_TOOL:workspace_list {}');
    expect(formatMockToolCall('demo_echo', { text: 'ok' })).toBe(
      'MOCK_TOOL:demo_echo {"text":"ok"}',
    );
    expect(
      formatMockStep({
        kind: 'tool-calls',
        calls: [{ name: 'a' }, { name: 'b', args: { n: 2 } }],
      }),
    ).toBe('MOCK_TOOL:a {}\nMOCK_TOOL:b {"n":2}');

    expect(() => formatMockText('   ')).toThrow();
    expect(() => formatMockError('   ')).toThrow();
    expect(() => formatMockToolCall('  ')).toThrow();
    expect(() => formatMockStep({ kind: 'tool-calls', calls: [] })).toThrow();
    expect(() => formatMockTurn([])).toThrow();
  });
});
