import { ipcMain } from 'electron';

export interface IpcDeps {
  selectProject: () => Promise<void>;
  switchProject: (dir: string) => Promise<void>;
  recentProjects: () => string[];
  openLogs: () => void;
  getUrl: () => string;
  /** 打开只读观察窗：主进程建窗并返回窗口 URL（浏览器模式由前端自己 window.open）。 */
  openObserve: (sessionId: string) => { url: string } | null;
  /** 导出会话：主进程弹保存框并写盘（绕开浏览器下载目录的权限问题）。 */
  saveFile: (filename: string, content: string) => Promise<{ saved: boolean; path?: string; error?: string }>;
}

/** 渲染进程全部能力都在白名单里；不暴露任意文件读写。 */
export function registerIpc(deps: IpcDeps): void {
  ipcMain.handle('project:select', () => deps.selectProject());
  ipcMain.handle('project:switch', (_e, dir: unknown) => {
    if (typeof dir !== 'string' || dir.length === 0) throw new Error('invalid project path');
    return deps.switchProject(dir);
  });
  ipcMain.handle('project:recent', () => deps.recentProjects());
  ipcMain.handle('logs:open', () => deps.openLogs());
  ipcMain.handle('backend:url', () => deps.getUrl());
  ipcMain.handle('observe:open', (_e, sessionId: unknown) => {
    if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 64) {
      throw new Error('invalid session id');
    }
    const opened = deps.openObserve(sessionId);
    if (!opened) throw new Error('backend not ready');
    return opened;
  });
  ipcMain.handle('export:save', (_e, filename: unknown, content: unknown) => {
    if (typeof filename !== 'string' || filename.length === 0) throw new Error('invalid filename');
    if (typeof content !== 'string') throw new Error('invalid content');
    return deps.saveFile(filename, content);
  });
}
