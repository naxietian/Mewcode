import type { BrowserWindow } from 'electron';
import { createWindow } from './window';
import type { WindowState } from './config';

/** 观察窗打开参数：只读、指定会话、沿用主窗口的 token。 */
export interface ObserveTarget {
  baseUrl: string;
  token: string;
  sessionId: string;
}

export interface ObserveDeps {
  preloadPath: string;
  onExternal: (url: string) => void;
}

/** 级联偏移：观察窗从主窗右下错开 32px，避免完全盖住主窗。 */
export const OBSERVE_OFFSET = 32;
export const OBSERVE_SIZE = { width: 1100, height: 760 };

/**
 * 观察窗 URL：`/?token=…&observe=1&session=<id>`。
 *
 * 只读语义由前端据 `observe=1` 决定（不显示输入框、审批按钮不可点）；
 * 桌面壳只负责把 URL 拼对并保证 token 不在窗口标题里出现。
 */
export function observeUrl(target: ObserveTarget): string {
  const url = new URL(`${target.baseUrl.replace(/\/+$/, '')}/`);
  url.searchParams.set('token', target.token);
  url.searchParams.set('observe', '1');
  url.searchParams.set('session', target.sessionId);
  return url.toString();
}

/** 主窗几何 → 观察窗几何（不持久化，所以每次打开都从主窗现算）。 */
export function cascadeBounds(
  main: { x?: number; y?: number; width: number; height: number },
  offset = OBSERVE_OFFSET,
): WindowState {
  return {
    width: OBSERVE_SIZE.width,
    height: OBSERVE_SIZE.height,
    x: (main.x ?? 80) + offset,
    y: (main.y ?? 80) + offset,
    maximized: false,
  };
}

/**
 * 建观察窗。几何不写入配置（`onStateChange` 空实现），关闭即销毁；
 * 生命周期由调用方（main.ts）通过 `set` 管理，主窗关闭/应用退出时统一收掉。
 */
export function createObserveWindow(
  target: ObserveTarget,
  mainBounds: { x?: number; y?: number; width: number; height: number },
  deps: ObserveDeps,
): BrowserWindow {
  return createWindow(observeUrl(target), cascadeBounds(mainBounds), {
    preloadPath: deps.preloadPath,
    // 观察窗位置是临时级联，不覆盖主窗保存的几何
    onStateChange: () => {},
    onExternal: deps.onExternal,
  });
}
