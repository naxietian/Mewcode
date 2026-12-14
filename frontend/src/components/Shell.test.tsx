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

  it('导出按钮回调到装配层', () => {
    const onExport = vi.fn();
    render(
      <MantineProvider>
        <Shell link="online" onExport={onExport}>
          <div>时间线</div>
        </Shell>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByTestId('export-session'));
    expect(onExport).toHaveBeenCalledTimes(1);
  });

  it('侧栏不再有压测按钮（按用户要求在 AC8 后移除）', () => {
    render(
      <MantineProvider>
        <Shell link="online">
          <div>时间线</div>
        </Shell>
      </MantineProvider>,
    );
    expect(screen.queryByTestId('seed-1000')).not.toBeInTheDocument();
  });

  it('点击旧会话把 currentId 切过去（App 再 activate + 回放）', () => {
    useSessionStore.setState({
      sessions: [
        { sessionId: '20260101-000000-m3t1', title: '第一条消息：苹果' },
        { sessionId: 's-new', title: '' },
      ] as never,
      currentId: 's-new',
    });
    renderShell();
    expect(screen.getByText('第一条消息：苹果')).toBeInTheDocument();
    expect(screen.getByText('新会话')).toBeInTheDocument();
    fireEvent.click(screen.getAllByTestId('session-item')[0]);
    expect(useSessionStore.getState().currentId).toBe('20260101-000000-m3t1');
  });

  it('状态文案三种取值', () => {
    expect(statusLabel('online')).toBe('已连接');
    expect(statusLabel('offline')).toBe('未连接');
  });

  it('观察模式：只读徽章出现，"＋ 新会话"与终端按钮不渲染', () => {
    render(
      <MantineProvider>
        <Shell link="online" readOnly onToggleTerminal={() => undefined} onNewSession={() => undefined}>
          <div>时间线</div>
        </Shell>
      </MantineProvider>,
    );
    expect(screen.getByTestId('readonly-badge')).toBeInTheDocument();
    expect(screen.queryByTestId('new-session')).not.toBeInTheDocument();
    expect(screen.queryByTestId('toggle-terminal')).not.toBeInTheDocument();
  });

  it('右键会话弹出菜单，点「在新窗口打开（只读）」才触发 onObserve(id)', async () => {
    const onObserve = vi.fn();
    useSessionStore.setState({ sessions: [{ sessionId: 's-a', title: '甲' }] as never, currentId: 's-a' });
    render(
      <MantineProvider>
        <Shell link="online" onObserve={onObserve}>
          <div>时间线</div>
        </Shell>
      </MantineProvider>,
    );
    // 菜单项默认不渲染：右键前不应出现
    expect(screen.queryByText('在新窗口打开（只读）')).not.toBeInTheDocument();
    // 左键只切会话，不弹菜单（D1 反馈：只有右键才出现「在新窗口打开（只读）」）
    fireEvent.click(screen.getByTestId('session-item'));
    expect(screen.queryByText('在新窗口打开（只读）')).not.toBeInTheDocument();
    // 右键只弹菜单，不直接开窗
    fireEvent.contextMenu(screen.getByTestId('session-item'));
    expect(onObserve).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText('在新窗口打开（只读）'));
    expect(onObserve).toHaveBeenCalledWith('s-a');
  });

  it('观察窗里点会话不会切换目标（D3：不能随意切换）', () => {
    useSessionStore.setState({
      sessions: [
        { sessionId: 's-a', title: '甲' },
        { sessionId: 's-b', title: '乙' },
      ] as never,
      currentId: 's-a',
    });
    render(
      <MantineProvider>
        <Shell link="online" readOnly>
          <div>时间线</div>
        </Shell>
      </MantineProvider>,
    );
    fireEvent.click(screen.getAllByTestId('session-item')[1]!);
    expect(useSessionStore.getState().currentId).toBe('s-a');
  });
});
