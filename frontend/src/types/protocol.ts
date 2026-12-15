/**
 * 协议类型（与 docs/02-protocol/events.md 一一对应；前端只读，不改字段名）。
 * 帧外壳固定五个字段，data 里各类型自带的字段见下方 payload 定义。
 */
export type EventType =
  | 'connected'
  | 'commands'
  | 'session'
  | 'stream_text'
  | 'thinking_text'
  | 'stream_end'
  | 'tool_use'
  | 'tool_result'
  | 'tool_output_chunk'
  | 'file_change'
  | 'turn_complete'
  | 'loop_complete'
  | 'usage'
  | 'error'
  | 'compact'
  | 'retry'
  | 'permission_request'
  | 'ask_user'
  | 'system'
  | 'command_done'
  | 'clear'
  | 'replay_user'
  | 'replay_assistant'
  | 'checkpoint'
  | 'rewind'
  | 'context_usage'
  | 'command_error'
  | 'resync_required'
  | 'todo_update'
  | 'mode'
  | 'pong';

/** 待办条目（events.md v1.1 `todo_update.items[]`）。 */
export interface TodoItem {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
  priority?: number | null;
}

export interface Envelope<T = Record<string, unknown>> {
  type: EventType;
  seq: number;
  sessionId: string;
  ts: number;
  data: T;
}

export interface ConnectedPayload {
  session: string;
  cwd: string;
}

export interface CommandItem {
  name: string;
  description?: string;
}

export interface CommandsPayload {
  commands: CommandItem[];
}

export interface ToolUsePayload {
  toolId: string;
  toolName: string;
  args: unknown;
}

export interface ToolResultPayload {
  toolId: string;
  toolName: string;
  output: string;
  isError: boolean;
  elapsed: number;
}

export interface ToolOutputChunkPayload {
  toolId: string;
  chunk: string;
  stream: string;
}

export type FileChangeKind = 'create' | 'modify' | 'delete';

export interface FileChangePayload {
  path: string;
  kind: FileChangeKind;
  before: string;
  after: string;
  toolId: string;
}

export interface PermissionRequestPayload {
  id: string;
  toolName: string;
  description: string;
}

export interface Question {
  question: string;
  header?: string;
  /** 与后端 AskUserRequestEvent.Question.options（字符串列表）一致 */
  options?: string[];
  multiSelect?: boolean;
}

export interface AskUserPayload {
  id: string;
  questions: Question[];
}

export interface UsagePayload {
  inputTokens: number;
  outputTokens: number;
}

/** 时间线检查点事件（events.md v1.4）。 */
export interface CheckpointPayload {
  id: number;
  recordCount: number;
  userText: string;
  ts: number;
  files: string[];
}

/** 回滚完成事件（events.md v1.4）。 */
export interface RewindPayload {
  id: number;
  mode: string;
  userText: string;
  recordCount: number;
}

/** 上下文用量事件（events.md v1.4）。 */
export interface ContextUsagePayload {
  used: number;
  window: number;
}

/** 检查点（GET /sessions/{id}/checkpoints 列表项，与 CheckpointPayload 同构）。 */
export interface Checkpoint {
  id: number;
  recordCount: number;
  userText: string;
  ts: number;
  files: string[];
}

export interface FilePreview {
  path: string;
  status: 'modified' | 'deleted' | 'created';
}

export interface CheckpointPreview {
  userText: string;
  recordCount: number;
  files: FilePreview[];
}

export interface RewindResult {
  changedFiles: string[];
  truncatedRecords: number;
  mode: string;
}

export interface SearchMatch {
  role: string;
  snippet: string;
  record: number;
}

export interface SearchHit {
  sessionId: string;
  title: string;
  mtime: number;
  matches: SearchMatch[];
}

export interface UsageReport {
  turns: { turn: number; input: number; output: number }[];
  totals: { input: number; output: number };
}

export interface ErrorPayload {
  message: string;
}

export interface CompactPayload {
  message: string;
  /** 压缩摘要字数（旧事件可能缺失）。 */
  summaryChars?: number;
  /** 原样保留的消息条数（旧事件可能缺失）。 */
  keepCount?: number;
  /** 压缩前后的 token 估算（旧事件可能缺失）。 */
  beforeTokens?: number;
  afterTokens?: number;
}

export interface RetryPayload {
  reason: string;
  waitMs: number;
}

export interface SessionInfo {
  sessionId: string;
  title?: string;
  messageCount?: number;
  updatedAt?: number;
  current?: boolean;
}

export interface HealthzResponse {
  ok: boolean;
}

export interface ApprovalsResponse {
  pending: string[];
}
