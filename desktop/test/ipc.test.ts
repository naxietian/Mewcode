import { describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => {
      handlers.set(channel, fn);
    },
  },
}));

import { registerIpc, type IpcDeps } from '../src/ipc';

function deps(overrides: Partial<IpcDeps> = {}): IpcDeps {
  return {
    selectProject: vi.fn(async () => {}),
    switchProject: vi.fn(async () => {}),
    recentProjects: vi.fn(() => ['C:\\a']),
    openLogs: vi.fn(),
    getUrl: vi.fn(() => 'http://127.0.0.1:5200/?token=x'),
    openObserve: vi.fn(() => ({ url: 'http://127.0.0.1:5200/?observe=1&session=s_1' })),
    saveFile: vi.fn(async () => ({ saved: true, path: 'C:\\Docs\\a.md' })),
    ...overrides,
  };
}

describe('IPC 白名单', () => {
  it('注册 7 个通道且转发到依赖', async () => {
    handlers.clear();
    const d = deps();
    registerIpc(d);
    expect([...handlers.keys()].sort()).toEqual([
      'backend:url',
      'export:save',
      'logs:open',
      'observe:open',
      'project:recent',
      'project:select',
      'project:switch',
    ]);
    await handlers.get('project:select')!({});
    await handlers.get('project:switch')!({}, 'C:\\b');
    await handlers.get('export:save')!({}, 'a.md', '# hi');
    expect(d.selectProject).toHaveBeenCalled();
    expect(d.switchProject).toHaveBeenCalledWith('C:\\b');
    expect(d.saveFile).toHaveBeenCalledWith('a.md', '# hi');
    expect(handlers.get('project:recent')!({})).toEqual(['C:\\a']);
    expect(handlers.get('backend:url')!({})).toBe('http://127.0.0.1:5200/?token=x');
    expect(handlers.get('observe:open')!({}, 's_1')).toEqual({
      url: 'http://127.0.0.1:5200/?observe=1&session=s_1',
    });
  });

  it('拒绝空路径/非字符串路径', () => {
    handlers.clear();
    registerIpc(deps());
    const fn = handlers.get('project:switch')!;
    expect(() => fn({}, '')).toThrow('invalid project path');
    expect(() => fn({}, 42)).toThrow('invalid project path');
    const observe = handlers.get('observe:open')!;
    expect(() => observe({}, '')).toThrow('invalid session id');
    expect(() => observe({}, 42)).toThrow('invalid session id');
  });
});
