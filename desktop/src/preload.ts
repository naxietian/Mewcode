import { contextBridge, ipcRenderer } from 'electron';

/** 渲染层唯一的桌面能力入口；页面本身仍是普通 web 页。 */
contextBridge.exposeInMainWorld('mewcodeDesktop', {
  selectProject: (): Promise<void> => ipcRenderer.invoke('project:select'),
  switchProject: (dir: string): Promise<void> => ipcRenderer.invoke('project:switch', dir),
  recentProjects: (): Promise<string[]> => ipcRenderer.invoke('project:recent'),
  openLogs: (): Promise<void> => ipcRenderer.invoke('logs:open'),
  backendUrl: (): Promise<string> => ipcRenderer.invoke('backend:url'),
  /** 导出会话：主进程弹保存框并写盘；返回 {saved,path} 或 {saved:false,error}。 */
  saveFile: (filename: string, content: string): Promise<{ saved: boolean; path?: string; error?: string }> =>
    ipcRenderer.invoke('export:save', filename, content),
});