/** 设置窗专用 preload：只回传表单值，不做别的事。 */
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('mewcodeSetup', {
  save: (values: unknown): Promise<{ error?: string }> => ipcRenderer.invoke('setup:save', values),
  cancel: (): void => ipcRenderer.send('setup:cancel'),
});