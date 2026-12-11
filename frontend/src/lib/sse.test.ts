import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectSse, parseSseChunk, SseStaleError, type SseMessage } from './sse';

afterEach(() => vi.unstubAllGlobals());

describe('parseSseChunk（纯解析器）', () => {
  it('按空行切帧，读出 id 与 data', () => {
    const { messages, rest } = parseSseChunk('id: 7\nevent: stream_text\ndata: {"text":"你"}\n\n');
    expect(messages).toEqual([{ id: '7', event: 'stream_text', data: '{"text":"你"}' }]);
    expect(rest).toBe('');
  });

  it('多行 data 用换行拼接', () => {
    const { messages } = parseSseChunk('data: a\ndata: b\n\n');
    expect(messages[0]?.data).toBe('a\nb');
  });

  it('忽略注释行（心跳/代理插入）', () => {
    const { messages } = parseSseChunk(': keep-alive\n\ndata: x\n\n');
    expect(messages).toEqual([{ data: 'x' }]);
  });

  it('不完整帧留在 rest 里等下一块', () => {
    const { messages, rest } = parseSseChunk('id: 1\ndata: {"a"');
    expect(messages).toEqual([]);
    expect(rest).toBe('id: 1\ndata: {"a"');
  });

  it('兼容 CRLF 与无 id 的帧', () => {
    const { messages } = parseSseChunk('data: 1\r\n\r\ndata: 2\r\n\r\n');
    expect(messages.map((m) => m.data)).toEqual(['1', '2']);
  });
});

describe('connectSse（fetch 流）', () => {
  function streamOf(chunks: string[]) {
    const enc = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        chunks.forEach((c) => controller.enqueue(enc.encode(c)));
        controller.close();
      },
    });
  }

  it('带 Bearer 与 Last-Event-ID 头，逐帧回调', async () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        calls.push(init);
        return new Response(
          streamOf(['id: 3\ndata: {"type":"pong"}\n\n', 'id: 4\ndata: {"type":"pong"}\n\n']),
          { status: 200 },
        );
      }),
    );

    const seen: SseMessage[] = [];
    await connectSse({
      url: '/events',
      token: 'tok',
      lastEventId: '2',
      onMessage: (m) => seen.push(m),
    });

    const headers = calls[0]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(headers['Last-Event-ID']).toBe('2');
    expect(headers.Accept).toBe('text/event-stream');
    expect(seen.map((m) => m.id)).toEqual(['3', '4']);
  });

  it('非 2xx 抛错并带状态码', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
    await expect(
      connectSse({ url: '/events', token: 'x', onMessage: () => void 0 }),
    ).rejects.toThrow(/401/);
  });

  it('超时没有新字节（含心跳）判定断线并抛 SseStaleError', async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(enc.encode('id: 1\ndata: {}\n\n'));
        // 之后既不关也不发：模拟拔网线后 TCP 还挂着
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })));

    await expect(
      connectSse({ url: '/events', token: 'x', onMessage: () => void 0, staleTimeoutMs: 60 }),
    ).rejects.toBeInstanceOf(SseStaleError);
  });

  it('abort 后安静退出，不抛错', async () => {
    const ac = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init: RequestInit) => {
        expect(init.signal).toBe(ac.signal);
        return new Response(streamOf(['id: 1\ndata: {}\n\n']), { status: 200 });
      }),
    );
    ac.abort();
    await expect(
      connectSse({ url: '/events', token: 'x', signal: ac.signal, onMessage: () => void 0 }),
    ).resolves.toBeUndefined();
  });
});