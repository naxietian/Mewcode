import { describe, expect, it, vi } from 'vitest';

const { createWindow } = vi.hoisted(() => ({
  createWindow: vi.fn(() => ({ setTitle: vi.fn() })),
}));
vi.mock('../src/window', () => ({ createWindow }));

import { cascadeBounds, createObserveWindow, observeUrl } from '../src/observe';

describe('观察窗 URL/几何', () => {
  it('拼出只读观察 URL：token/observe/session 都在 query 里', () => {
    const url = new URL(
      observeUrl({ baseUrl: 'http://127.0.0.1:5200', token: 'tok-1', sessionId: 's_abc' }),
    );
    expect(url.pathname).toBe('/');
    expect(url.searchParams.get('token')).toBe('tok-1');
    expect(url.searchParams.get('observe')).toBe('1');
    expect(url.searchParams.get('session')).toBe('s_abc');
  });

  it('baseUrl 末尾带斜杠也不产生双斜杠', () => {
    const url = observeUrl({ baseUrl: 'http://127.0.0.1:5200/', token: 't', sessionId: 's' });
    expect(url.startsWith('http://127.0.0.1:5200/?')).toBe(true);
  });

  it('从主窗右下错开 32px，且不持久化最大化', () => {
    expect(cascadeBounds({ x: 100, y: 200, width: 1280, height: 800 })).toEqual({
      width: 1100,
      height: 760,
      x: 132,
      y: 232,
      maximized: false,
    });
  });

  it('主窗没有坐标时用 80 兜底', () => {
    const b = cascadeBounds({ width: 1280, height: 800 });
    expect([b.x, b.y]).toEqual([112, 112]);
  });

  it('createObserveWindow 用 observe URL 建窗，且不写回主窗几何', () => {
    createWindow.mockClear();
    const win = createObserveWindow(
      { baseUrl: 'http://127.0.0.1:5200', token: 't', sessionId: 's_1' },
      { x: 10, y: 10, width: 1280, height: 800 },
      { preloadPath: 'C:\\app\\preload.js', onExternal: vi.fn() },
    );
    expect(win).toBeTruthy();
    const [url, bounds, deps] = createWindow.mock.calls[0] as unknown as [
      string,
      { x?: number; y?: number },
      { onStateChange: (s: unknown) => void },
    ];
    expect(url).toContain('observe=1');
    expect(url).toContain('session=s_1');
    expect([bounds.x, bounds.y]).toEqual([42, 42]);
    // 观察窗移动不触发主窗几何保存：回调是空实现
    expect(() => deps.onStateChange({ width: 1, height: 1, maximized: false })).not.toThrow();
  });
});
