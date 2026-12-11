import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadMarkdown, exportFilename } from './download';

describe('downloadMarkdown', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('创建带 download 属性的链接并点击', () => {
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

    downloadMarkdown('会话.md', '# hi');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual(['会话.md']);
    vi.unstubAllGlobals();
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