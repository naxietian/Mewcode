import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { Shell, statusLabel } from './Shell';
import { useSessionStore } from '../stores/session';

beforeEach(() => {
  useSessionStore.setState({ token: '', sessions: [], currentId: null, healthy: false });
});

function renderShell(link: 'online' | 'reconnecting' | 'offline' = 'online') {
  return render(
    <MantineProvider>
      <Shell link={link}>
        <div>时间线</div>
      </Shell>
    </MantineProvider>,
  );
}

describe('Shell（三栏骨架）', () => {
  it('顶栏显示品牌与连接状态', () => {
    renderShell('reconnecting');
    expect(screen.getByText('mewcode')).toBeInTheDocument();
    expect(screen.getByText('重连中…')).toBeInTheDocument();
  });

  it('会话为空时给出空态，不渲染假会话', () => {
    renderShell();
    expect(screen.getByText('还没有会话')).toBeInTheDocument();
    expect(screen.queryAllByTestId('session-item')).toHaveLength(0);
  });

  it('渲染会话列表并高亮当前会话', () => {
    useSessionStore.setState({ sessions: [{ sessionId: 's-a' }, { sessionId: 's-b' }], currentId: 's-b' });
    renderShell();
    expect(screen.getAllByTestId('session-item')).toHaveLength(2);
    expect(screen.getAllByTestId('session-item')[1]).toHaveAttribute('data-active', 'true');
  });

  it('新会话按钮回调到装配层', () => {
    const onNew = vi.fn();
    render(
      <MantineProvider>
        <Shell link="online" onNewSession={onNew}>
          <div>时间线</div>
        </Shell>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByTestId('new-session'));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it('压测按钮灌 1000 块（不依赖 URL 令牌）', () => {
    const onSeed = vi.fn();
    render(
      <MantineProvider>
        <Shell link="online" onSeed={onSeed}>
          <div>时间线</div>
        </Shell>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByTestId('seed-1000'));
    expect(onSeed).toHaveBeenCalledWith(1000);
  });

  it('状态文案三种取值', () => {
    expect(statusLabel('online')).toBe('已连接');
    expect(statusLabel('offline')).toBe('未连接');
  });
});