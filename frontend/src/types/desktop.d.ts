/**
 * Electron 壳（desktop/src/preload.ts）通过 contextBridge 注入的桌面能力。
 * 纯浏览器里不存在；调用方必须判空后回退。
 */
export interface DesktopBridge {
  /** 导出文件走主进程保存框（绕开 Chromium 下载目录的 ACL 问题）。 */
  saveFile?: (filename: string, content: string) => Promise<{ saved: boolean; path?: string; error?: string }>;
  /** 打开某个会话的只读观察窗；后端未就绪时返回 null。 */
  openObserve?: (sessionId: string) => Promise<{ url: string } | null>;
}

declare global {
  interface Window {
    mewcodeDesktop?: DesktopBridge;
  }
}

export {};
