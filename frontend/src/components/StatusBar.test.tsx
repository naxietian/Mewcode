import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { StatusBar, fmt } from './StatusBar';

function renderBar(props: Partial<Parameters<typeof StatusBar>[0]> = {}) {
  return render(
    <MantineProvider>
      <StatusBar sessionId="abcdef123456" blocks={3} usage={null} {...props} />
    </MantineProvider>,
  );
}

function progressSection(): HTMLElement {
  const section = screen.getByTestId('context-bar').querySelector('[role="progressbar"]');
  expect(section).not.toBeNull();
  return section as HTMLElement;
}

describe('fmt（用量数字缩写）', () => {
  it('千/百万级各保留一位小数，小数量原样', () => {
    expect(fmt(0)).toBe('0');
    expect(fmt(999)).toBe('999');
    expect(fmt(1_000)).toBe('1.0k');
    expect(fmt(1_234)).toBe('1.2k');
    expect(fmt(1_000_000)).toBe('1.0M');
    expect(fmt(2_500_000)).toBe('2.5M');
  });

  it('999_960 四舍五入到百万级，不显示 1000.0k', () => {
    expect(fmt(999_960)).toBe('1.0M');
    expect(fmt(999_999)).toBe('1.0M');
    expect(fmt(999_499)).toBe('999.5k');
  });
});

describe('StatusBar（本轮/累计用量与上下文压力）', () => {
  it('本轮 ↑ 与本轮 ↓、累计缩写、上下文压力条按比例填充', () => {
    renderBar({
      usage: { input: 100, output: 20 },
      totals: { input: 1_000, output: 200 },
      context: { used: 50_000, window: 200_000 },
    });
    expect(screen.getByTestId('usage')).toHaveTextContent('本轮 ↑100 ↓20');
    expect(screen.getByTestId('usage-totals')).toHaveTextContent('累计 ↑1.0k ↓200');
    const bar = screen.getByTestId('context-bar');
    expect(bar).toHaveAttribute('data-level', 'ok');
    expect(progressSection()).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByTestId('context-percent')).toHaveTextContent('25%');
  });

  it('低于 10% 时百分比保留一位小数，小对话能看到增长', () => {
    renderBar({ context: { used: 611, window: 128_000 } });
    expect(screen.getByTestId('context-percent')).toHaveTextContent('0.5%');
  });

  it('上下文占用 80%–95% 用警示色、≥95% 用危急色', () => {
    const first = renderBar({ context: { used: 85_000, window: 100_000 } });
    expect(screen.getByTestId('context-bar')).toHaveAttribute('data-level', 'warning');
    expect(progressSection().getAttribute('style') ?? '').toContain('yellow');
    first.unmount();

    renderBar({ context: { used: 96_000, window: 100_000 } });
    expect(screen.getByTestId('context-bar')).toHaveAttribute('data-level', 'error');
    expect(progressSection().getAttribute('style') ?? '').toContain('red');
  });

  it('缺 usage / context 时显示占位且不渲染压力条', () => {
    renderBar({ usage: null, totals: undefined, context: undefined });
    expect(screen.queryByTestId('context-bar')).not.toBeInTheDocument();
    expect(screen.getByTestId('usage')).toHaveTextContent('本轮 —');
    expect(screen.getByTestId('usage-totals')).toHaveTextContent('累计 ↑0 ↓0');
  });

  it('used 为 0 时即使 window 有值也不渲染压力条', () => {
    renderBar({ context: { used: 0, window: 100_000 } });
    expect(screen.queryByTestId('context-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('context-percent')).not.toBeInTheDocument();
  });
});
