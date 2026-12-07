import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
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
    useSessionStore.setState({ sessions: [{ sessionId: 's-a', cwd: '/a' }, { sessionId: 's-b', cwd: '/b' }], currentId: 's-b' });
    renderShell();
    expect(screen.getAllByTestId('session-item')).toHaveLength(2);
    expect(screen.getAllByTestId('session-item')[1]).toHaveAttribute('data-active', 'true');
  });

  it('状态文案三种取值', () => {
    expect(statusLabel('online')).toBe('已连接');
    expect(statusLabel('offline')).toBe('未连接');
  });
});