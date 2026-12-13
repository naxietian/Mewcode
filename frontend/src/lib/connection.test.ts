import { describe, expect, it } from 'vitest';
import { Connection } from './connection';
import { SseHttpError } from './sse';
import type { Envelope } from '../types/protocol';

function env(seq: number, type: Envelope['type'] = 'stream_text'): Envelope {
  return { type, seq, sessionId: 's1', ts: 0, data: { text: `t${seq}` } };
}

interface SseCall {
  lastEventId?: string;
  url: string;
  push: (e: Envelope) => void;
  end: () => void;
}

function makeHarness(opts: { onResync?: (id: number | null) => void; sessionId?: string } = {}) {
  const events: Envelope[] = [];
  const statuses: string[] = [];
  const sleeps: number[] = [];
  const calls: SseCall[] = [];
  const wsSent: string[] = [];
  let wsClosed = 0;

  const conn = new Connection({
    token: 'tok',
    sessionId: opts.sessionId,
    onEvent: (e) => events.push(e),
    onStatus: (s) => statuses.push(s),
    onResync: opts.onResync,
    connectSse: (o) => {
      let finish: () => void = () => undefined;
      const p = new Promise<void>((resolve) => {
        finish = resolve;
      });
      o.signal?.addEventListener('abort', () => finish(), { once: true });
      calls.push({ lastEventId: o.lastEventId, url: o.url, push: (e) => o.onMessage({ data: JSON.stringify(e) }), end: () => finish() });
      o.onOpen?.();
      return p;
    },
    openWs: () => ({
      send: (d) => wsSent.push(d),
      close: () => {
        wsClosed += 1;
      },
    }),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  });

  return { conn, events, statuses, sleeps, calls, wsSent, get wsClosed() { return wsClosed; } };
}

/** 让挂起的 promise 链跑完（setTimeout 0 是宏任务，足够冲刷本轮微任务）。 */
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Connection（SSE 下行 + WS 上行）', () => {
  it('收到协议帧转发给 onEvent', async () => {
    const h = makeHarness();
    h.conn.start();
    await flush();
    h.calls[0]!.push(env(1));
    expect(h.events).toHaveLength(1);
    expect(h.statuses[0]).toBe('connecting');
  });

  it('重复 seq 丢弃，不重复上屏', async () => {
    const h = makeHarness();
    h.conn.start();
    await flush();
    h.calls[0]!.push(env(1));
    h.calls[0]!.push(env(1));
    expect(h.events).toHaveLength(1);
    h.conn.stop();
  });

  it('SSE 结束后按 1s、2s 退避重连，并携带 Last-Event-ID', async () => {
    const h = makeHarness();
    h.conn.start();
    await flush();
    h.calls[0]!.push(env(1));
    h.calls[0]!.end();
    await flush();
    expect(h.sleeps).toEqual([1000]);
    expect(h.calls[1]!.lastEventId).toBe('1');
    h.calls[1]!.end();
    await flush();
    expect(h.sleeps).toEqual([1000, 2000]);
    h.conn.stop();
  });

  it('seq 缺口不猜内容：断开重连并全量重放', async () => {
    const resynced: Array<number | null> = [];
    const h = makeHarness({ onResync: (id) => resynced.push(id) });
    h.conn.start();
    await flush();
    h.calls[0]!.push(env(1));
    h.calls[0]!.push(env(4)); // 跳号
    await flush();
    expect(resynced).toEqual([null]);
    expect(h.calls.length).toBeGreaterThanOrEqual(2);
    h.conn.stop();
  });

  it('sendUp 走 WS，JSON 一条指令', async () => {
    const h = makeHarness();
    h.conn.start();
    expect(h.conn.sendUp({ type: 'cancel' })).toBe(true);
    expect(h.wsSent).toEqual(['{"type":"cancel"}']);
    h.conn.stop();
  });

  it('stop 关闭 WS 并停止重连', async () => {
    const h = makeHarness();
    h.conn.start();
    h.conn.stop();
    expect(h.wsClosed).toBe(1);
    const before = h.calls.length;
    await flush();
    expect(h.calls.length).toBe(before);
  });

  it('SSE 建立后上报 open，徽章不会一直停在重连中', async () => {
    const h = makeHarness();
    h.conn.start();
    await flush();
    expect(h.statuses).toContain('open');
    h.conn.stop();
  });

  it('start(lastSeq) 让第一次 SSE 带上 Last-Event-ID', async () => {
    const h = makeHarness();
    h.conn.start(41);
    await flush();
    expect(h.calls[0]!.lastEventId).toBe('41');
    h.calls[0]!.push(env(42));
    await flush();
    expect(h.events.map((e) => e.seq)).toEqual([42]);
    h.conn.stop();
  });

  it('WS 断开后 1 秒自动重连（否则断网恢复后上行消息会丢）', async () => {
    let opened = 0;
    let last: { send: () => void; close: () => void; onclose?: ((ev?: unknown) => void) | null } | undefined;
    const conn = new Connection({
      token: 'tok',
      onEvent: () => undefined,
      connectSse: () => new Promise<void>(() => undefined),
      openWs: () => {
        opened += 1;
        last = { send: () => undefined, close: () => undefined };
        return last;
      },
    });
    conn.start();
    expect(opened).toBe(1);
    last!.onclose?.();
    await new Promise((r) => setTimeout(r, 1100));
    expect(opened).toBe(2);
    conn.stop();
  });

  it('401 停止重试并上报 unauthorized', async () => {
    const statuses: string[] = [];
    let attempts = 0;
    const conn = new Connection({
      token: 'tok',
      onEvent: () => undefined,
      onStatus: (s) => statuses.push(s),
      connectSse: async () => {
        attempts += 1;
        throw new SseHttpError(401);
      },
      openWs: () => ({ send: () => undefined, close: () => undefined }),
      sleep: () => Promise.resolve(),
    });
    conn.start();
    await flush();
    await flush();
    expect(statuses).toContain('unauthorized');
    expect(attempts).toBe(1);
    conn.stop();
  });

  it('观察模式把会话 id 带进 /events 查询参数，普通窗口不带', async () => {
    const observed = makeHarness({ sessionId: 's 1' });
    observed.conn.start();
    await flush();
    expect(observed.calls[0]?.url).toBe('/events?session=s%201');
    observed.conn.stop();

    const plain = makeHarness();
    plain.conn.start();
    await flush();
    expect(plain.calls[0]?.url).toBe('/events');
    plain.conn.stop();
  });
});
