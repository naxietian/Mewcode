import { describe, expect, it } from 'vitest';
import { sessionToMarkdown } from './markdown';
import type { Block } from '../stores/reduce';

const base = (b: Partial<Block>): Block => ({ id: 'b', kind: 'assistant', ...b });

describe('sessionToMarkdown（会话导出）', () => {
  it('用户/助手/工具/审批完整输出，审批带结论', () => {
    const blocks: Block[] = [
      base({ kind: 'user', text: '跑一下' }),
      base({ kind: 'assistant', text: '好的' }),
      base({ kind: 'tool', toolId: 't1', toolName: 'Bash', args: { command: 'ls' }, output: 'a.txt\n', elapsed: 12 }),
      base({
        kind: 'permission',
        permission: { id: 'p1', toolName: 'Bash', description: '执行 ls' },
      }),
    ];
    const md = sessionToMarkdown(blocks, {
      title: '演示会话',
      exportedAt: new Date('2026-12-11T10:00:00'),
      decisions: { p1: 'allow' },
    });

    expect(md).toContain('# 演示会话');
    expect(md).toContain('## 用户\n\n跑一下');
    expect(md).toContain('### 工具 Bash（完成）');
    expect(md).toContain('"command": "ls"');
    expect(md).toContain('a.txt');
    expect(md).toContain('审批：Bash — 执行 ls → 允许');
    expect(md).toContain('导出时间：2026-12-11 10:00');
  });

  it('工具输出含 ``` 时用更长的围栏，不破版', () => {
    const blocks: Block[] = [
      base({ kind: 'tool', toolId: 't1', toolName: 'Bash', output: '```\ninner\n```' }),
    ];
    const md = sessionToMarkdown(blocks);
    expect(md).toContain('````\n```\ninner\n```\n````');
  });

  it('工具输出超过 10 KB 截断并注明原文长度', () => {
    const big = 'x'.repeat(10_500);
    const md = sessionToMarkdown([base({ kind: 'tool', toolId: 't1', toolName: 'Bash', output: big })]);
    expect(md).toContain('已截断，原文 10500 字');
    expect(md.length).toBeLessThan(big.length + 500);
  });

  it('空会话也有标题与结尾换行', () => {
    const md = sessionToMarkdown([]);
    expect(md.startsWith('# mewcode 会话')).toBe(true);
    expect(md.endsWith('\n')).toBe(true);
  });

  it('审批未答复时明确写“未答复”', () => {
    const md = sessionToMarkdown([
      base({ kind: 'permission', permission: { id: 'p2', toolName: 'WriteFile', description: '写 a.txt' } }),
    ]);
    expect(md).toContain('→ 未答复');
  });
});