import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { TodoPanel } from './TodoPanel';
import { useSessionStore } from '../stores/session';
import type { TodoItem } from '../types/protocol';

const todos: TodoItem[] = [
  { id: 't1', content: '拆分协议', status: 'completed' },
  { id: 't2', content: '实现面板', status: 'in_progress' },
  { id: 't3', content: '补测试', status: 'pending' },
];

beforeEach(() => {
  useSessionStore.setState({ todos: [] });
});

function renderPanel(onRequestUpdate?: () => void) {
  return render(
    <MantineProvider>
      <TodoPanel onRequestUpdate={onRequestUpdate} />
    </MantineProvider>,
  );
}

describe('TodoPanel（只读待办面板）', () => {
  it('空列表不渲染面板', () => {
    const { container } = renderPanel();
    expect(container.querySelector('[data-testid="todo-panel"]')).toBeNull();
  });

  it('渲染三态与已完成计数', () => {
    useSessionStore.setState({ todos });
    renderPanel();
    expect(screen.getByTestId('todo-count')).toHaveTextContent('1/3');
    const items = screen.getAllByTestId('todo-item');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveAttribute('data-status', 'completed');
    expect(items[1]).toHaveAttribute('data-status', 'in_progress');
    expect(screen.getByText('补测试')).toBeInTheDocument();
  });

  it('“让 AI 更新”只触发回调，面板本身不提供改状态的控件', () => {
    const onRequestUpdate = vi.fn();
    useSessionStore.setState({ todos });
    renderPanel(onRequestUpdate);
    fireEvent.click(screen.getByTestId('todo-request-update'));
    expect(onRequestUpdate).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryAllByRole('button')).toHaveLength(1);
  });
});
