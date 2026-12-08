import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createApi } from './api';

type Call = { url: string; init: RequestInit };

function mockFetch(handler: (call: Call) => Response) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return handler({ url, init });
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

afterEach(() => vi.unstubAllGlobals());

describe('api 客户端', () => {
  it('所有请求都带 Bearer 令牌', async () => {
    const calls = mockFetch(() => json({ ok: true }));
    const api = createApi('tok-123');
    await api.healthz();
    expect(calls[0]?.url).toBe('/healthz');
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe('Bearer tok-123');
  });

  it('sendMessage 以 JSON POST /messages，202 视为成功', async () => {
    const calls = mockFetch(() => json({ accepted: true }, 202));
    const api = createApi('t');
    await api.sendMessage('你好');
    expect(calls[0]?.url).toBe('/messages');
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ content: '你好' });
  });

  it('settleApproval 遇到 409 返回 already_settled 而不是抛错', async () => {
    mockFetch(() => json({ error: 'already_settled' }, 409));
    const api = createApi('t');
    await expect(api.settleApproval('perm_1', 'allow')).resolves.toEqual({
      ok: false,
      reason: 'already_settled',
    });
  });

  it('非 2xx 抛出带状态码的 ApiError', async () => {
    mockFetch(() => json({ error: 'unauthorized' }, 401));
    const api = createApi('bad');
    const err = await api.healthz().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
  });

  it('listApprovals 返回 pending id 列表', async () => {
    mockFetch(() => json({ pending: ['perm_1', 'ask_2'] }));
    const api = createApi('t');
    await expect(api.listApprovals()).resolves.toEqual(['perm_1', 'ask_2']);
  });

  it('history 打 /sessions/{id}/messages 并带回 seq 与事件', async () => {
    const calls = mockFetch(() =>
      json({ sessionId: 's 1', seq: 7, events: [{ type: 'stream_text', seq: 7, sessionId: 's 1', ts: 0, data: { text: 'x' } }] }),
    );
    const api = createApi('t');
    const h = await api.history('s 1');
    expect(calls[0]?.url).toBe('/sessions/s%201/messages');
    expect(h.seq).toBe(7);
    expect(h.events).toHaveLength(1);
  });
});