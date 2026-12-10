import { contextBridge, ipcRenderer } from 'electron';

/** 渲染层唯一的桌面能力入口；页面本身仍是普通 web 页。 */
contextBridge.exposeInMainWorld('mewcodeDesktop', {
  selectProject: (): Promise<void> => ipcRenderer.invoke('project:select'),
  switchProject: (dir: string): Promise<void> => ipcRenderer.invoke('project:switch', dir),
  recentProjects: (): Promise<string[]> => ipcRenderer.invoke('project:recent'),
  openLogs: (): Promise<void> => ipcRenderer.invoke('logs:open'),
  backendUrl: (): Promise<string> => ipcRenderer.invoke('backend:url'),
});