import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: class {},
  dialog: { showOpenDialog: vi.fn() },
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
  nativeTheme: { shouldUseDarkColors: false },
  screen: { getPrimaryDisplay: vi.fn() },
}));

const { setupWindowHtml } = await import('../src/setupWindow');

describe('设置窗 API Key 掩码', () => {
  const masked = 'sk-ws-****fKOs';

  it('输入框是可见文本而不是密码框，避免前后缀也被点遮住', () => {
    const html = setupWindowHtml({});
    expect(html).toMatch(/<input id="apiKey" type="text"/);
    expect(html).not.toContain('type="password"');
  });

  it('已有 Key 时把掩码预填进输入框，并提示不修改即保持原样', () => {
    const html = setupWindowHtml({ apiKeyMasked: masked });
    expect(html).toContain(`"apiKeyMasked":"${masked}"`);
    expect(html).toContain('keyEl.value = masked;');
    expect(html).toContain('不修改就保持原样');
  });

  it('提交时输入框仍是原掩码就视为保留旧 Key', () => {
    const html = setupWindowHtml({ apiKeyMasked: masked });
    expect(html).toContain('keyNow === masked');
    expect(html).toContain('const keepKey = !!masked && (!keyNow || keyNow === masked);');
  });
});
