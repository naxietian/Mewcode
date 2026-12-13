import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadMarkdown, exportFilename } from './download';

describe('downloadMarkdown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { mewcodeDesktop?: unknown }).mewcodeDesktop;
    vi.unstubAllGlobals();
  });

  it('浏览器模式：创建带 download 属性的链接并点击', async () => {
    const createObjectURL = vi.fn(() => 'blob:fake');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const clicked: string[] = [];
    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = realCreate(tag);
      if (tag === 'a') {
        el.click = () => clicked.push((el as HTMLAnchorElement).download);
      }
      return el;
    });

    const r = await downloadMarkdown('会话.md', '# hi');

    expect(r.saved).toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual(['会话.md']);
  });

  it('桌面壳：走 preload 的 saveFile，不再用 <a download>', async () => {
    const saveFile = vi.fn(async () => ({ saved: true, path: 'C:\\Docs\\a.md' }));
    (globalThis as { mewcodeDesktop?: unknown }).mewcodeDesktop = { saveFile };

    const r = await downloadMarkdown('a.md', '# hi');

    expect(saveFile).toHaveBeenCalledWith('a.md', '# hi');
    expect(r).toEqual({ saved: true, path: 'C:\\Docs\\a.md' });
  });

  it('桌面壳写盘失败时把错误回传（不静默吞掉）', async () => {
    (globalThis as { mewcodeDesktop?: unknown }).mewcodeDesktop = {
      saveFile: async () => ({ saved: false, error: 'EACCES' }),
    };

    await expect(downloadMarkdown('a.md', 'x')).resolves.toEqual({ saved: false, error: 'EACCES' });
  });
});

describe('exportFilename', () => {
  it('带时间戳并清理非法字符', () => {
    const name = exportFilename('a/b:c*d?', new Date('2026-12-11T09:05:00'));
    expect(name).toBe('a_b_c_d_-20261211-0905.md');
  });

  it('空标题回退 mewcode', () => {
    expect(exportFilename(undefined, new Date('2026-12-11T09:05:00'))).toBe('mewcode-20261211-0905.md');
  });
});