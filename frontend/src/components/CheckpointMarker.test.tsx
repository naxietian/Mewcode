import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { CheckpointMarker } from './CheckpointMarker';
import { Timeline } from './Timeline';
import type { Block } from '../stores/reduce';
import type { Checkpoint } from '../types/protocol';

const cp: Checkpoint = {
  id: 3,
  recordCount: 7,
  userText: '把首页配色改深一点，顺便补上暗色模式的对比度',
  ts: 1730000000000,
  files: ['frontend/src/theme.ts'],
};

function renderMarker(props: Partial<React.ComponentProps<typeof CheckpointMarker>> = {}) {
  const onRewind = vi.fn();
  render(
    <MantineProvider env="test">
      <CheckpointMarker checkpoint={cp} onRewind={onRewind} {...props} />
    </MantineProvider>,
  );
  return onRewind;
}

async function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: /回滚到此/ }));
}

describe('CheckpointMarker（时间线检查点）', () => {
  it('点击"回滚到此"展开三档', async () => {
    const onRewind = renderMarker();
    await openMenu();
    expect(await screen.findByText('恢复代码和对话')).toBeInTheDocument();
    expect(screen.getByText('只恢复对话')).toBeInTheDocument();
    expect(screen.getByText('只恢复代码')).toBeInTheDocument();
    expect(screen.getByText('取消')).toBeInTheDocument();
    expect(onRewind).not.toHaveBeenCalled();
  });

  it('选档后弹确认，确认才回调', async () => {
    const onRewind = renderMarker();
    await openMenu();
    fireEvent.click(await screen.findByText('只恢复对话'));
    expect(await screen.findByRole('button', { name: '确认' })).toBeInTheDocument();
    expect(screen.getByText(/确认回滚/)).toBeInTheDocument();
    // 确认区带上 userText（超 40 字截断）与影响说明
    expect(screen.getByText(/把首页配色改深一点/)).toBeInTheDocument();
    expect(screen.getByText(/文件将被还原|对话将被截断/)).toBeInTheDocument();
    expect(onRewind).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: '确认' }));
    expect(onRewind).toHaveBeenCalledTimes(1);
    expect(onRewind).toHaveBeenCalledWith('conversation_only');
  });

  it('确认区可以返回重选档位', async () => {
    const onRewind = renderMarker();
    await openMenu();
    fireEvent.click(await screen.findByText('只恢复代码'));
    fireEvent.click(await screen.findByRole('button', { name: '返回' }));
    expect(await screen.findByText('恢复代码和对话')).toBeInTheDocument();
    expect(onRewind).not.toHaveBeenCalled();
  });

  it('userText 超 40 字符截断，且不切断 emoji 代理对', async () => {
    const longCp: Checkpoint = { ...cp, userText: 'a'.repeat(39) + '😀😀' };
    renderMarker({ checkpoint: longCp });
    await openMenu();
    fireEvent.click(await screen.findByText('只恢复对话'));
    const expected = `「${'a'.repeat(39)}😀…」`;
    const shown = screen.getByText(expected).textContent ?? '';
    expect(shown).toBe(expected);
    // 截断处不能留下孤立的高/低代理项
    expect(shown).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });

  it('disabled 时按钮标记 aria-disabled 且不展开', () => {
    const onRewind = renderMarker({ disabled: true });
    const trigger = screen.getByRole('button', { name: /回滚到此/ });
    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(trigger);
    expect(screen.queryByText('恢复代码和对话')).not.toBeInTheDocument();
    expect(onRewind).not.toHaveBeenCalled();
  });
});

describe('Timeline 检查点接入', () => {
  it('checkpoint 块渲染标记并把回滚回调透传（含 checkpoint 与档位）', async () => {
    const onRewind = vi.fn();
    const blocks: Block[] = [{ id: 'cp1', kind: 'checkpoint', checkpoint: cp }];
    render(
      <MantineProvider env="test">
        <Timeline blocks={blocks} onRewind={onRewind} />
      </MantineProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /回滚到此/ }));
    fireEvent.click(await screen.findByText('只恢复对话'));
    fireEvent.click(await screen.findByRole('button', { name: '确认' }));
    expect(onRewind).toHaveBeenCalledWith(cp, 'conversation_only');
  });

  it('没有 checkpoint 帧的老会话不渲染标记', () => {
    render(
      <MantineProvider env="test">
        <Timeline blocks={[{ id: 'u1', kind: 'user', text: '旧消息' }]} />
      </MantineProvider>,
    );
    expect(screen.queryByTestId('checkpoint-marker')).not.toBeInTheDocument();
  });
});
