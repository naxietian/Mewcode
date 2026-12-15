import { describe, expect, it } from 'vitest';
import { emptyStream, reduceEvent, reduceTodos, type Block } from './reduce';
import type { Envelope, EventType } from '../types/protocol';

function ev(type: EventType, data: Record<string, unknown>, seq = 1): Envelope {
  return { type, seq, sessionId: 's1', ts: 0, data };
}

const b = (blocks: Block[]) => emptyStream(blocks);

describe('reduceEvent（事件 → 时间线块）', () => {
  it('连续 stream_text 合并成一个 assistant 块', () => {
    let s = b([]);
    s = reduceEvent(s, ev('stream_text', { text: '你' }));
    s = reduceEvent(s, ev('stream_text', { text: '好' }));
    expect(s.blocks).toHaveLength(1);
    expect(s.blocks[0]).toMatchObject({ kind: 'assistant', text: '你好' });
  });

  it('thinking_text 与正文各成一块，互不串', () => {
    let s = b([]);
    s = reduceEvent(s, ev('thinking_text', { text: '想' }));
    s = reduceEvent(s, ev('stream_text', { text: '说' }));
    s = reduceEvent(s, ev('thinking_text', { text: '再想' }));
    expect(s.blocks.map((x) => x.kind)).toEqual(['thinking', 'assistant', 'thinking']);
    expect(s.blocks.map((x) => x.text)).toEqual(['想', '说', '再想']);
  });

  it('system 事件读 message 字段（后端载荷是 {message}）', () => {
    const s = reduceEvent(b([]), ev('system', { message: '已切换到计划模式' }));
    expect(s.blocks[0]).toMatchObject({ kind: 'system', text: '已切换到计划模式' });
  });

  it('system 事件兼容旧的 text 字段，两者都在时以 message 为准', () => {
    const s = reduceEvent(b([]), ev('system', { message: 'm', text: 't' }));
    expect(s.blocks[0]).toMatchObject({ kind: 'system', text: 'm' });
  });

  it('tool_use 与 tool_result 按 toolId 配对，保持调用顺序', () => {
    let s = b([]);
    s = reduceEvent(s, ev('tool_use', { toolId: 't1', toolName: 'ReadFile', args: { path: 'a' } }));
    s = reduceEvent(s, ev('tool_use', { toolId: 't2', toolName: 'Bash', args: { cmd: 'ls' } }));
    s = reduceEvent(
      s,
      ev('tool_result', { toolId: 't1', toolName: 'ReadFile', output: 'hello', isError: false, elapsed: 12 }),
    );
    expect(s.blocks).toHaveLength(2);
    expect(s.blocks[0]).toMatchObject({ kind: 'tool', toolId: 't1', output: 'hello', elapsed: 12 });
    expect(s.blocks[1]).toMatchObject({ kind: 'tool', toolId: 't2' });
  });

  it('重复的 tool_use 不追加第二张卡（m09643 双 ExitPlanMode 卡）', () => {
    let s = b([]);
    s = reduceEvent(s, ev('tool_use', { toolId: 't1', toolName: 'ExitPlanMode', args: {} }, 1));
    s = reduceEvent(s, ev('tool_use', { toolId: 't1', toolName: 'ExitPlanMode', args: {} }, 2));
    expect(s.blocks).toHaveLength(1);
    s = reduceEvent(
      s,
      ev('tool_result', { toolId: 't1', toolName: 'ExitPlanMode', output: 'No plan file found.', isError: true }, 3),
    );
    expect(s.blocks[0]).toMatchObject({
      kind: 'tool',
      toolId: 't1',
      isError: true,
      output: 'No plan file found.',
    });
  });

  it('tool_output_chunk 追加到流式输出，tool_result 到达后落终态', () => {
    let s = b([]);
    s = reduceEvent(s, ev('tool_use', { toolId: 't1', toolName: 'Bash', args: {} }));
    s = reduceEvent(s, ev('tool_output_chunk', { toolId: 't1', chunk: 'line1\n' }));
    s = reduceEvent(s, ev('tool_output_chunk', { toolId: 't1', chunk: 'line2\n' }));
    expect(s.blocks[0]).toMatchObject({ outputStream: 'line1\nline2\n' });
    expect(s.blocks[0].output).toBeUndefined();

    s = reduceEvent(s, ev('tool_result', { toolId: 't1', toolName: 'Bash', output: 'line1\nline2\n', isError: false }));
    expect(s.blocks[0]).toMatchObject({ output: 'line1\nline2\n' });
    expect(s.blocks[0].outputStream).toBeUndefined();
  });

  it('file_change 挂到对应工具块；找不到就独立成块', () => {
    let s = b([]);
    s = reduceEvent(s, ev('tool_use', { toolId: 't1', toolName: 'EditFile', args: {} }));
    s = reduceEvent(
      s,
      ev('file_change', { path: 'a.java', kind: 'modify', before: 'x', after: 'y', toolId: 't1' }),
    );
    s = reduceEvent(
      s,
      ev('file_change', { path: 'b.java', kind: 'create', before: '', after: 'z', toolId: 't9' }),
    );
    expect(s.blocks.filter((x) => x.kind === 'tool')).toHaveLength(2);
    expect(s.blocks[0]?.fileChange).toMatchObject({ path: 'a.java' });
    expect(s.blocks[1]?.fileChange).toMatchObject({ path: 'b.java' });
  });

  it('permission_request 与 ask_user 各自成卡，带原始 payload', () => {
    let s = b([]);
    s = reduceEvent(s, ev('permission_request', { id: 'perm_1', toolName: 'Bash', description: '跑 ls' }));
    s = reduceEvent(s, ev('ask_user', { id: 'ask_2', questions: [{ question: '选哪个' }] }));
    expect(s.blocks).toHaveLength(2);
    expect(s.blocks[0]).toMatchObject({ kind: 'permission', permission: { id: 'perm_1' } });
    expect(s.blocks[1]).toMatchObject({ kind: 'question', questions: [{ question: '选哪个' }] });
  });

  it('clear 清空时间线', () => {
    let s = b([]);
    s = reduceEvent(s, ev('stream_text', { text: 'x' }));
    s = reduceEvent(s, ev('clear', {}));
    expect(s.blocks).toEqual([]);
  });

  it('切换会话的历史回放：用户/助手消息各成块', () => {
    let s = b([]);
    s = reduceEvent(s, ev('replay_user', { text: '你好' }));
    s = reduceEvent(s, ev('replay_assistant', { text: '在的' }));
    expect(s.blocks).toHaveLength(2);
    expect(s.blocks[0]).toMatchObject({ kind: 'user', text: '你好' });
    expect(s.blocks[1]).toMatchObject({ kind: 'assistant', text: '在的' });
  });

  it('未知/控制类事件不产生块', () => {
    const s = reduceEvent(b([]), ev('pong', {}));
    expect(s.blocks).toEqual([]);
  });
});

describe('reduceTodos（整表替换）', () => {
  const old = [{ id: 't1', content: '旧', status: 'pending' as const }];

  it('todo_update 整体替换，不做增量合并', () => {
    const next = reduceTodos(
      old,
      ev('todo_update', {
        items: [
          { id: 't2', content: '新一', status: 'in_progress' },
          { id: 't3', content: '新二', status: 'completed' },
        ],
      }),
    );
    expect(next).toHaveLength(2);
    expect(next[0]).toMatchObject({ id: 't2', status: 'in_progress' });
    expect(next.some((x) => x.id === 't1')).toBe(false);
  });

  it('空 items 等于清空', () => {
    expect(reduceTodos(old, ev('todo_update', { items: [] }))).toEqual([]);
  });

  it('状态非法的条目被丢弃，但保留其余', () => {
    const next = reduceTodos(
      old,
      ev('todo_update', {
        items: [
          { id: 'ok', content: '合法', status: 'pending' },
          { id: 'bad', content: '非法', status: 'done' },
        ],
      }),
    );
    expect(next.map((x) => x.id)).toEqual(['ok']);
  });

  it('非 todo_update 事件原样返回', () => {
    expect(reduceTodos(old, ev('stream_text', { text: 'x' }))).toBe(old);
  });
});

describe('reduceEvent（检查点 / 回退 / 用量）', () => {
  it('checkpoint 事件生成检查点块并保留 id', () => {
    const s = reduceEvent(
      emptyStream(),
      ev('checkpoint', { id: 3, recordCount: 7, userText: 'u', ts: 1, files: ['a.ts'] }),
    );
    expect(s.blocks).toHaveLength(1);
    expect(s.blocks[0]?.kind).toBe('checkpoint');
    expect(s.blocks[0]?.checkpoint).toEqual({
      id: 3,
      recordCount: 7,
      userText: 'u',
      ts: 1,
      files: ['a.ts'],
    });
  });

  it('rewind 丢弃该检查点之后的所有块，并在末尾留系统提示', () => {
    let s = emptyStream();
    s = reduceEvent(s, ev('checkpoint', { id: 0, recordCount: 2, userText: 'a', ts: 1, files: [] }));
    s = reduceEvent(s, ev('replay_user', { text: '第二轮', record: 2 }));
    s = reduceEvent(s, ev('replay_assistant', { text: '回答' }));
    s = reduceEvent(
      s,
      ev('rewind', { id: 0, mode: 'code_and_conversation', userText: 'a', recordCount: 2 }),
    );
    expect(s.blocks.filter((b) => b.kind === 'checkpoint')).toHaveLength(1);
    expect(s.blocks.some((b) => b.kind === 'user')).toBe(false);
    expect(s.blocks[s.blocks.length - 1]?.kind).toBe('system');
    expect(s.blocks[s.blocks.length - 1]?.text).toContain('已回退到此检查点');
  });

  it('rewind 找不到对应检查点时原样返回（容错）', () => {
    const s = reduceEvent(emptyStream(), ev('replay_user', { text: 'x' }));
    const after = reduceEvent(
      s,
      ev('rewind', { id: 99, mode: 'code_only', userText: '', recordCount: 0 }),
    );
    expect(after).toBe(s);
  });

  it('code_only 回滚不截断时间线（服务端对话未变），只补系统提示', () => {
    let s = emptyStream();
    s = reduceEvent(s, ev('checkpoint', { id: 0, recordCount: 2, userText: 'a', ts: 1, files: [] }));
    s = reduceEvent(s, ev('replay_user', { text: '第二轮', record: 2 }));
    s = reduceEvent(s, ev('replay_assistant', { text: '回答' }));
    s = reduceEvent(s, ev('rewind', { id: 0, mode: 'code_only', userText: 'a', recordCount: 2 }));
    // 对话块全保留：只有代码回滚，时间线不该像换了个会话
    expect(s.blocks.filter((b) => b.kind === 'checkpoint')).toHaveLength(1);
    expect(s.blocks.some((b) => b.kind === 'user' && b.text === '第二轮')).toBe(true);
    expect(s.blocks.some((b) => b.kind === 'assistant' && b.text === '回答')).toBe(true);
    expect(s.blocks[s.blocks.length - 1]?.kind).toBe('system');
    expect(s.blocks[s.blocks.length - 1]?.text).toContain('只恢复代码');
  });

  it('replay 帧保留 record 锚点，context_usage 不产生块', () => {
    let s = reduceEvent(emptyStream(), ev('replay_user', { text: 'x', record: 5 }));
    expect(s.blocks[0]?.record).toBe(5);
    s = reduceEvent(s, ev('replay_assistant', { text: 'y', record: 6 }));
    expect(s.blocks[1]?.record).toBe(6);
    s = reduceEvent(s, ev('replay_user', { text: 'z' }));
    expect(s.blocks[2]?.record).toBeUndefined();
    const before = s.blocks.length;
    s = reduceEvent(s, ev('context_usage', { used: 1, window: 2 }));
    expect(s.blocks).toHaveLength(before);
  });

  it('compact 事件带指标时生成 block.compact，老事件缺字段时留空', () => {
    const withMetrics = reduceEvent(
      emptyStream(),
      ev('compact', { message: 'Compacted: 9000 -> 3000', summaryChars: 2100, keepCount: 6 }, 3),
    );
    expect(withMetrics.blocks[0]?.kind).toBe('compact');
    expect(withMetrics.blocks[0]?.compact).toEqual({ keepCount: 6, summaryChars: 2100 });

    const legacy = reduceEvent(emptyStream(), ev('compact', { message: '上下文已压缩' }, 4));
    expect(legacy.blocks[0]?.text).toBe('上下文已压缩');
    expect(legacy.blocks[0]?.compact).toBeUndefined();
  });
});
