/**
 * 工具卡 schema（D6）：按工具名把原始 args 折成"人看的摘要"，未知工具回退 JSON。
 * 前端不判断业务语义，只做展示映射——真相仍在后端。
 */
import type { FileChangePayload } from '../types/protocol';

export interface ToolView {
  toolName: string;
  detail: string;
  file?: FileChangePayload;
}

type Args = Record<string, unknown>;

function asArgs(args: unknown): Args {
  return args && typeof args === 'object' ? (args as Args) : {};
}

function str(v: unknown): string {
  return v == null ? '' : String(v);
}

function compact(value: unknown, max = 200): string {
  let text: string;
  try {
    text = value === undefined ? '' : JSON.stringify(value);
  } catch {
    text = String(value);
  }
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function describeTool(input: {
  toolName?: string;
  args?: unknown;
  fileChange?: FileChangePayload;
}): ToolView {
  const name = input.toolName ?? '';
  const a = asArgs(input.args);
  const lower = name.toLowerCase();
  const file = input.fileChange;

  if (file) {
    return { toolName: name, detail: `${file.kind} ${file.path}`, file };
  }

  if (lower === 'bash' || lower === 'shell' || lower === 'terminal') {
    return { toolName: name, detail: str(a.cmd ?? a.command ?? a.script) || compact(a) };
  }

  if (lower.startsWith('read')) {
    const path = str(a.path ?? a.file ?? a.filePath);
    const offset = a.offset != null ? str(a.offset) : '';
    const limit = a.limit != null ? str(a.limit) : '';
    const range = offset || limit ? `（第 ${offset || '?'} 行起，${limit || '?'} 行）` : '';
    return { toolName: name, detail: path ? `${path}${range}` : compact(a) };
  }

  if (lower.startsWith('write') || lower.startsWith('edit') || lower.startsWith('create')) {
    return { toolName: name, detail: str(a.path ?? a.file ?? a.filePath) || compact(a) };
  }

  if (lower === 'glob' || lower === 'search') {
    const pattern = str(a.pattern ?? a.query);
    const base = str(a.path ?? a.cwd);
    return { toolName: name, detail: base ? `${pattern} @ ${base}` : pattern || compact(a) };
  }

  if (lower === 'grep') {
    return { toolName: name, detail: str(a.pattern ?? a.query) || compact(a) };
  }

  if (lower === 'task' || lower === 'agent') {
    return { toolName: name, detail: str(a.description ?? a.prompt ?? a.task).slice(0, 200) || compact(a) };
  }

  return { toolName: name, detail: compact(a) };
}