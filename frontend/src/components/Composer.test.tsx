import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { Composer } from './Composer';

const wrap = (ui: React.ReactElement) => render(<MantineProvider>{ui}</MantineProvider>);

describe('Composer（输入区）', () => {
  it('Enter 发送并清空，Shift+Enter 不发送', () => {
    const onSend = vi.fn();
    wrap(<Composer onSend={onSend} />);
    const input = screen.getByPlaceholderText('给 mewcode 说点什么…') as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: '你好' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('你好');
    expect(input.value).toBe('');
  });

  it('空文本时发送按钮禁用', () => {
    wrap(<Composer onSend={() => undefined} />);
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
  });

  it('输入命令前缀时显示命令提示并按前缀过滤', () => {
    wrap(
      <Composer
        onSend={() => undefined}
        commands={[
          { name: '/help', description: '帮助' },
          { name: '/clear', description: '清屏' },
        ]}
      />,
    );
    const input = screen.getByPlaceholderText('给 mewcode 说点什么…');
    fireEvent.change(input, { target: { value: '/he' } });
    expect(screen.getByText('/help')).toBeInTheDocument();
    expect(screen.queryByText('/clear')).not.toBeInTheDocument();
  });
});