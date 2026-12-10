import { ipcMain } from 'electron';

export interface IpcDeps {
  selectProject: () => Promise<void>;
  switchProject: (dir: string) => Promise<void>;
  recentProjects: () => string[];
  openLogs: () => void;
  getUrl: () => string;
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
}