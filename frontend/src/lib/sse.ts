/**
 * 极简 SSE 客户端（spec 决策：手写 fetch 解析，不用 EventSource）。
 * 原因：EventSource 不能带 Authorization 头，重连与 Last-Event-ID 也要自己控。
 * 只处理协议用到的三种字段：id / event / data；注释行（心跳）丢弃。
 */
export interface SseMessage {
  id?: string;
  event?: string;
  data: string;
}

/** 非 2xx：调用方据此区分 401（令牌问题，不该无限重试）与普通断线。 */
export class SseHttpError extends Error {
  constructor(public readonly status: number) {
    super(`SSE 连接失败：HTTP ${status}`);
    this.name = 'SseHttpError';
  }
}

export interface SseConnectOptions {
  url: string;
  token: string;
  lastEventId?: string;
  signal?: AbortSignal;
  onMessage: (msg: SseMessage) => void;
  /** 响应头到达（HTTP 200、流可用）时回调一次，用于把状态从 connecting 切到 open。 */
  onOpen?: () => void;
  /** 多少毫秒没有任何字节就判定断线；默认 25s（服务端 15s 一次心跳）。 */
  staleTimeoutMs?: number;
}

export function parseSseChunk(buffer: string): { messages: SseMessage[]; rest: string } {
  const messages: SseMessage[] = [];
  let rest = buffer;

  for (;;) {
    const match = /\r?\n\r?\n/.exec(rest);
    if (!match) break;
    const body = rest.slice(0, match.index);
    rest = rest.slice(match.index + match[0].length);
    const message = parseFrame(body);
    if (message) messages.push(message);
  }

  return { messages, rest };
}

function parseFrame(body: string): SseMessage | null {
  let id: string | undefined;
  let event: string | undefined;
  const dataLines: string[] = [];

  for (const line of body.split(/\r?\n/)) {
    if (line === '' || line.startsWith(':')) continue; // 注释/空行：心跳
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');

    if (field === 'id') id = value;
    else if (field === 'event') event = value;
    else if (field === 'data') dataLines.push(value);
  }

  if (!id && !event && dataLines.length === 0) return null;
  return { id, event, data: dataLines.join('\n') };
}

/** 连接在超时内没有任何字节（连心跳都没有）→ 视为断线，交给上层重连并改状态。 */
export class SseStaleError extends Error {
  constructor() {
    super('SSE 长时间无数据，判定为断线');
    this.name = 'SseStaleError';
  }
}

/** 读到流结束（或 abort）为止；非 2xx 抛错。 */
export async function connectSse(opts: SseConnectOptions): Promise<void> {
  const staleMs = opts.staleTimeoutMs ?? 25_000;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${opts.token}`,
    Accept: 'text/event-stream',
  };
  if (opts.lastEventId) headers['Last-Event-ID'] = opts.lastEventId;

  let res: Response;
  try {
    res = await fetch(opts.url, { headers, signal: opts.signal });
  } catch (e) {
    if (isAbort(e)) return;
    throw e;
  }

  if (!res.ok) throw new SseHttpError(res.status);
  if (opts.signal?.aborted) return;
  opts.onOpen?.();
  if (!res.body) return;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const readOnce = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new SseStaleError()), staleMs);
    });
    try {
      return await Promise.race([reader.read(), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    for (;;) {
      const { done, value } = await readOnce();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { messages, rest } = parseSseChunk(buffer);
      buffer = rest;
      for (const m of messages) opts.onMessage(m);
    }
  } catch (e) {
    // SseStaleError 向上抛：Connection 会关连接、退避重连、状态改回"重连中"
    if (!isAbort(e)) throw e;
  }
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}