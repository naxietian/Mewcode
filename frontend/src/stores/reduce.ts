/**
 * 事件流 → 时间线块。纯函数，方便测试；Zustand 只做壳。
 *
 * 归并规则（spec F5–F11）：
 * - 连续的 stream_text / thinking_text 各合并进"尾部同类块"
 * - tool_use / tool_result / tool_output_chunk / file_change 按 toolId 配对
 * - permission_request / ask_user 各成一张卡，答完由会话层移出 pending
 * - clear 清空；控制类事件（connected/turn_complete/usage…）不产生块
 */
import type { Envelope, FileChangePayload, Question, TodoItem } from '../types/protocol';

export type BlockKind =
  | 'user'
  | 'assistant'
  | 'thinking'
  | 'tool'
  | 'permission'
  | 'question'
  | 'error'
  | 'compact'
  | 'retry'
  | 'system';

export interface Block {
  id: string;
  kind: BlockKind;
  text?: string;
  toolId?: string;
  toolName?: string;
  args?: unknown;
  output?: string;
  outputStream?: string;
  isError?: boolean;
  elapsed?: number;
  permission?: { id: string; toolName: string; description: string };
  askId?: string;
  questions?: Question[];
  retry?: { reason: string; waitMs: number };
  fileChange?: FileChangePayload;
}

export interface StreamState {
  blocks: Block[];
  nextId: number;
}

export function emptyStream(blocks: Block[] = []): StreamState {
  return { blocks, nextId: blocks.length + 1 };
}

const TODO_STATUSES = new Set(['pending', 'in_progress', 'completed']);

/**
 * 待办事件 → 整表替换（spec B1：一次调用即整表替换，不做增量合并）。
 * 非 todo_update 事件原样返回；脏数据丢弃对应条目而不是整个面板报错。
 */
export function reduceTodos(current: TodoItem[], env: Envelope): TodoItem[] {
  if (env.type !== 'todo_update') return current;
  const raw = (env.data as { items?: unknown }).items;
  if (!Array.isArray(raw)) return [];
  const items: TodoItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const status = String(item.status ?? '');
    if (!TODO_STATUSES.has(status)) continue;
    items.push({
      id: String(item.id ?? ''),
      content: String(item.content ?? ''),
      status: status as TodoItem['status'],
      priority: typeof item.priority === 'number' ? item.priority : null,
    });
  }
  return items;
}

function push(state: StreamState, block: Omit<Block, 'id'>): StreamState {
  const id = `b${state.nextId}`;
  return { blocks: [...state.blocks, { ...block, id }], nextId: state.nextId + 1 };
}

function appendText(state: StreamState, kind: 'assistant' | 'thinking', text: string): StreamState {
  const last = state.blocks[state.blocks.length - 1];
  if (last && last.kind === kind) {
    const blocks = state.blocks.slice();
    blocks[blocks.length - 1] = { ...last, text: (last.text ?? '') + text };
    return { ...state, blocks };
  }
  return push(state, { kind, text });
}

function updateTool(state: StreamState, toolId: string, patch: Partial<Block>): StreamState {
  const idx = state.blocks.findIndex((x) => x.kind === 'tool' && x.toolId === toolId);
  if (idx === -1) {
    return push(state, { kind: 'tool', toolId, ...patch });
  }
  const blocks = state.blocks.slice();
  blocks[idx] = { ...blocks[idx], ...patch };
  return { ...state, blocks };
}

export function reduceEvent(state: StreamState, env: Envelope): StreamState {
  const d = (env.data ?? {}) as Record<string, unknown>;

  switch (env.type) {
    case 'stream_text':
      return appendText(state, 'assistant', String(d.text ?? ''));
    case 'thinking_text':
      return appendText(state, 'thinking', String(d.text ?? ''));
    case 'connected':
    case 'commands':
    case 'turn_complete':
    case 'loop_complete':
    case 'usage':
    case 'pong':
      return state;
    case 'tool_use':
      return push(state, {
        kind: 'tool',
        toolId: String(d.toolId ?? ''),
        toolName: String(d.toolName ?? ''),
        args: d.args,
      });
    case 'tool_result':
      return updateTool(state, String(d.toolId ?? ''), {
        toolName: d.toolName != null ? String(d.toolName) : undefined,
        output: String(d.output ?? ''),
        outputStream: undefined,
        isError: Boolean(d.isError),
        elapsed: typeof d.elapsed === 'number' ? d.elapsed : undefined,
      });
    case 'tool_output_chunk': {
      const toolId = String(d.toolId ?? '');
      const existing = state.blocks.find((x) => x.kind === 'tool' && x.toolId === toolId);
      return updateTool(state, toolId, {
        outputStream: (existing?.outputStream ?? '') + String(d.chunk ?? ''),
      });
    }
    case 'file_change':
      return updateTool(state, String(d.toolId ?? ''), {
        fileChange: {
          path: String(d.path ?? ''),
          kind: String(d.kind ?? 'modify') as FileChangePayload['kind'],
          before: String(d.before ?? ''),
          after: String(d.after ?? ''),
          toolId: String(d.toolId ?? ''),
        },
      });
    case 'permission_request':
      return push(state, {
        kind: 'permission',
        permission: {
          id: String(d.id ?? ''),
          toolName: String(d.toolName ?? ''),
          description: String(d.description ?? ''),
        },
      });
    case 'ask_user':
      return push(state, {
        kind: 'question',
        askId: String(d.id ?? ''),
        questions: Array.isArray(d.questions) ? (d.questions as Question[]) : [],
      });
    case 'error':
      return push(state, { kind: 'error', text: String(d.message ?? '未知错误') });
    case 'compact':
      return push(state, { kind: 'compact', text: String(d.message ?? '上下文已压缩') });
    case 'retry':
      return push(state, {
        kind: 'retry',
        retry: { reason: String(d.reason ?? ''), waitMs: Number(d.waitMs ?? 0) },
      });
    case 'system':
      return push(state, { kind: 'system', text: String(d.text ?? '') });
    case 'replay_user':
      return push(state, { kind: 'user', text: String(d.text ?? '') });
    case 'replay_assistant':
      return push(state, { kind: 'assistant', text: String(d.text ?? '') });
    case 'clear':
      return emptyStream();
    default:
      return state;
  }
}
