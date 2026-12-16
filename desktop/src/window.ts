import { BrowserWindow, nativeTheme, screen, shell } from 'electron';
import { join } from 'node:path';
import { appIconPath } from './assets';
import type { WindowState } from './config';
import { isInternalUrl, isSafeExternalUrl } from './nav';

export interface WindowDeps {
  preloadPath: string;
  onStateChange: (state: WindowState) => void;
  /** 外链一律交给系统浏览器；窗口内不允许开新窗。 */
  onExternal: (url: string) => void;
}

/** 按持久化几何建窗；坐标落在屏幕外（换显示器后）就回退居中。 */
export function createWindow(url: string, state: WindowState, deps: WindowDeps): BrowserWindow {
  const bounds = restoreBounds(state);
  const icon = appIconPath();
  const win = new BrowserWindow({
    ...bounds,
    ...(icon ? { icon } : {}),
    minWidth: 960,
    minHeight: 600,
    // 先显示窗口再等页面：禁用 GPU 的环境里 ready-to-show 偶尔不触发，不能拿它当显示条件。
    show: true,
    // 加载期底色跟随系统/用户选的明暗，避免浅色模式下先闪一块深色底
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1b1e' : '#f8f9fa',
    title: 'mewcode',
    webPreferences: {
      preload: deps.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
    },
  });

  if (state.maximized) win.maximize();
  win.once('ready-to-show', () => {
    if (!win.isVisible()) win.show();
  });

  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (isSafeExternalUrl(target)) deps.onExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, target) => {
    // 只允许留在本机后端页面（URL 解析后比对 host，前缀匹配会被 127.0.0.1.evil.com 绕过）
    if (!isInternalUrl(target)) {
      event.preventDefault();
      if (isSafeExternalUrl(target)) deps.onExternal(target);
    }
  });

  // F5 刷新：Electron 的 reload 菜单项默认只绑 Ctrl/Cmd+R，验收清单里大家习惯按 F5
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F5') {
      event.preventDefault();
      win.webContents.reload();
    }
  });

  let timer: NodeJS.Timeout | null = null;
  const report = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (win.isDestroyed()) return;
      deps.onStateChange({
        ...win.getNormalBounds(),
        maximized: win.isMaximized(),
      });
    }, 500);
  };
  win.on('resize', report);
  win.on('move', report);
  win.on('maximize', report);
  win.on('unmaximize', report);

  void win.loadURL(url);
  return win;
}

/** 保存的窗口位置必须与某块屏幕相交，否则居中，避免窗口"消失"。 */
export function restoreBounds(state: WindowState): { width: number; height: number; x?: number; y?: number } {
  const width = Math.max(960, Math.round(state.width));
  const height = Math.max(600, Math.round(state.height));
  if (state.x === undefined || state.y === undefined) return { width, height };
  const visible = screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return state.x! < b.x + b.width - 80 && state.x! + width > b.x + 80 && state.y! < b.y + b.height - 80 && state.y! + height > b.y + 80;
  });
  return visible ? { width, height, x: Math.round(state.x), y: Math.round(state.y) } : { width, height };
}
