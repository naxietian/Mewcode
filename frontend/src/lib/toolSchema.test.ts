import { describe, expect, it } from 'vitest';
import { describeTool } from './toolSchema';
import type { FileChangePayload } from '../types/protocol';

const fc = (over: Partial<FileChangePayload> = {}): FileChangePayload => ({
  path: 'src/A.java',
  kind: 'modify',
  before: 'old',
  after: 'new',
  toolId: '',
  ...over,
});

describe('describeTool（工具名 → 卡片视图，schema 驱动）', () => {
  it('Bash 显示命令行', () => {
    const v = describeTool({ toolName: 'Bash', args: { cmd: 'ls -la' } });
    expect(v.detail).toBe('ls -la');
    expect(v.file).toBeUndefined();
  });

  it('ReadFile 显示路径与行号范围', () => {
    const v = describeTool({ toolName: 'ReadFile', args: { path: 'src/A.java', offset: 10, limit: 20 } });
    expect(v.detail).toContain('src/A.java');
    expect(v.detail).toContain('10');
    expect(v.detail).toContain('20');
  });

  it('编辑类工具带 file_change 时给出前后文，不再重复参数', () => {
    const v = describeTool({ toolName: 'EditFile', args: { path: 'src/A.java' }, fileChange: fc() });
    expect(v.file).toMatchObject({ path: 'src/A.java', before: 'old', after: 'new', kind: 'modify' });
  });

  it('未知工具回退为紧凑 JSON，不抛错', () => {
    const v = describeTool({ toolName: 'MysteryTool', args: { a: 1, b: 'x' } });
    expect(v.detail).toContain('"a":1');
  });

  it('缺参数不炸', () => {
    expect(() => describeTool({ toolName: 'ReadFile' })).not.toThrow();
    expect(() => describeTool({})).not.toThrow();
  });
});