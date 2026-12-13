import { describe, expect, it, vi } from 'vitest';

const expose = vi.fn();
const invoke = vi.fn();

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: expose },
  ipcRenderer: { invoke },
}));

describe('preload 暴露面', () => {
  it('只向 window.mewcodeDesktop 暴露白名单能力', async () => {
    await import('../src/preload');
    expect(expose).toHaveBeenCalledTimes(1);
    const [name, api] = expose.mock.calls[0];
    expect(name).toBe('mewcodeDesktop');
    expect(Object.keys(api).sort()).toEqual([
      'backendUrl',
      'openLogs',
      'openObserve',
      'recentProjects',
      'saveFile',
      'selectProject',
      'switchProject',
    ]);
  });

  it('调用转发到对应 IPC 通道', async () => {
    await import('../src/preload');
    const api = expose.mock.calls[0][1];
    await api.selectProject();
    await api.switchProject('C:\\proj');
    await api.recentProjects();
    await api.openLogs();
    await api.backendUrl();
    await api.openObserve('s_1');
    await api.saveFile('a.md', '# hi');
    expect(invoke.mock.calls).toEqual([
      ['project:select'],
      ['project:switch', 'C:\\proj'],
      ['project:recent'],
      ['logs:open'],
      ['backend:url'],
      ['observe:open', 's_1'],
      ['export:save', 'a.md', '# hi'],
    ]);
  });
});
