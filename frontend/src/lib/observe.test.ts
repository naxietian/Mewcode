import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeUrl, openObserveWindow, parseObserve } from './observe';

afterEach(() => {
  delete (globalThis as { mewcodeDesktop?: unknown }).mewcodeDesktop;
  vi.restoreAllMocks();
});

describe('parseObserve', () => {
  it('识别观察模式与被观察会话', () => {
    expect(parseObserve('?observe=1&session=abc')).toEqual({ enabled: true, sessionId: 'abc' });
    expect(parseObserve('observe=1&session=abc')).toEqual({ enabled: true, sessionId: 'abc' });
  });

  it('普通窗口不受 session 参数影响', () => {
    expect(parseObserve('?session=abc')).toEqual({ enabled: false, sessionId: null });
    expect(parseObserve('')).toEqual({ enabled: false, sessionId: null });
  });

  it('observe=1 但没带会话时 sessionId 为 null', () => {
    expect(parseObserve('?observe=1')).toEqual({ enabled: true, sessionId: null });
    expect(parseObserve('?observe=1&session=%20')).toEqual({ enabled: true, sessionId: null });
  });
});

describe('observeUrl', () => {
  it('拼出带 token/observe/session 的地址并去掉多余尾斜杠', () => {
    const url = observeUrl('http://127.0.0.1:5200/', 'a b+c', 's-1');
    expect(url.startsWith('http://127.0.0.1:5200/?')).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get('token')).toBe('a b+c');
    expect(params.get('observe')).toBe('1');
    expect(params.get('session')).toBe('s-1');
  });
});

describe('openObserveWindow', () => {
  it('桌面桥存在时走 IPC，不落 window.open', async () => {
    const openObserve = vi.fn().mockResolvedValue({ url: 'http://127.0.0.1:1/?observe=1&session=s1' });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    (globalThis as { mewcodeDesktop?: unknown }).mewcodeDesktop = { openObserve };
    await expect(openObserveWindow('s1', { token: 't' })).resolves.toBe('desktop');
    expect(openObserve).toHaveBeenCalledWith('s1');
    expect(open).not.toHaveBeenCalled();
  });

  it('桌面桥返回 null（后端未就绪）时抛错', async () => {
    (globalThis as { mewcodeDesktop?: unknown }).mewcodeDesktop = { openObserve: vi.fn().mockResolvedValue(null) };
    await expect(openObserveWindow('s1', { token: 't' })).rejects.toThrow('桌面壳尚未就绪');
  });

  it('纯浏览器退回 window.open', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await expect(openObserveWindow('s2', { token: 'tok', baseUrl: 'http://127.0.0.1:5200' })).resolves.toBe('browser');
    expect(open).toHaveBeenCalledOnce();
    expect(String(open.mock.calls[0]?.[0])).toContain('observe=1');
  });

  it('会话 id 为空直接拒绝', async () => {
    await expect(openObserveWindow('  ', { token: 't' })).rejects.toThrow('会话 id 不能为空');
  });
});
