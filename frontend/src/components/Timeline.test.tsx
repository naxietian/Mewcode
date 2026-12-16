import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { Timeline } from './Timeline';
import type { Block } from '../stores/reduce';

function b(partial: Partial<Block> & Pick<Block, 'kind'>): Block {
  return { id: partial.id ?? 'x', ...partial } as Block;
}

function renderTimeline(blocks: Block[]) {
  return render(
    <MantineProvider>
      <Timeline blocks={blocks} />
    </MantineProvider>,
  );
}

describe('Timeline（时间线渲染）', () => {
  it('空时间线给出空态', () => {
    renderTimeline([]);
    expect(screen.getByText('还没有消息，发一句话开始')).toBeInTheDocument();
  });

  it('用户消息与助手 Markdown 都上屏', () => {
    renderTimeline([
      b({ id: 'u1', kind: 'user', text: '你好' }),
      b({ id: 'a1', kind: 'assistant', text: '**加粗** 与代码' }),
    ]);
    expect(screen.getByText('你好')).toBeInTheDocument();
    expect(screen.getByText('加粗')).toBeInTheDocument();
  });

  it('思考块默认折叠，点开可见内容', async () => {
    renderTimeline([b({ id: 't1', kind: 'thinking', text: '先想一下' })]);
    expect(screen.getByText('思考')).toBeInTheDocument();
    expect(screen.queryByText('先想一下')).not.toBeInTheDocument();
    screen.getByText('思考').click();
    expect(await screen.findByText('先想一下')).toBeInTheDocument();
  });

  it('工具块显示工具名与结果', () => {
    renderTimeline([
      b({ id: 'tool1', kind: 'tool', toolId: 't1', toolName: 'ReadFile', output: '文件内容' }),
    ]);
    expect(screen.getByText('ReadFile')).toBeInTheDocument();
    expect(screen.getByText('文件内容')).toBeInTheDocument();
  });

  it('错误/压缩/重试各成一块', () => {
    renderTimeline([
      b({ id: 'e1', kind: 'error', text: '超时了' }),
      b({ id: 'c1', kind: 'compact', text: '上下文已压缩' }),
      b({ id: 'r1', kind: 'retry', retry: { reason: '限流', waitMs: 2000 } }),
    ]);
    expect(screen.getByText('超时了')).toBeInTheDocument();
    expect(screen.getByText('上下文已压缩')).toBeInTheDocument();
    expect(screen.getByText(/限流/)).toBeInTheDocument();
  });

  it('压缩块带指标时显示保留条数与摘要字数（老块回退到原文）', () => {
    renderTimeline([
      b({ id: 'c1', kind: 'compact', text: 'Compacted: 9000 -> 3000', compact: { keepCount: 6, summaryChars: 2100 } }),
      b({ id: 'c2', kind: 'compact', text: '旧事件没有指标' }),
    ]);
    expect(screen.getByText('上下文已压缩 · 保留 6 条 · 摘要 2100 字')).toBeInTheDocument();
    expect(screen.getByText('旧事件没有指标')).toBeInTheDocument();
  });

  it('等首字期间在尾部显示「等待模型响应」占位，带已等待秒数', () => {
    render(
      <MantineProvider>
        <Timeline blocks={[b({ id: 'u1', kind: 'user', text: '跑一下测试' })]} waiting />
      </MantineProvider>,
    );
    expect(screen.getByTestId('waiting-hint')).toBeInTheDocument();
    expect(screen.getByTestId('waiting-hint')).toHaveTextContent('等待模型响应…');
    // 用户气泡还在：占位是追加在尾部，不是替换时间线
    expect(screen.getByText('跑一下测试')).toBeInTheDocument();
  });

  it('未在等首字时不渲染占位（首个产出事件后由上层撤掉 waiting）', () => {
    render(
      <MantineProvider>
        <Timeline blocks={[b({ id: 'u1', kind: 'user', text: '跑一下测试' })]} />
      </MantineProvider>,
    );
    expect(screen.queryByTestId('waiting-hint')).not.toBeInTheDocument();
  });

  it('空时间线 + 等首字时也给占位，而不是「还没有消息」空态', () => {
    render(
      <MantineProvider>
        <Timeline blocks={[]} waiting />
      </MantineProvider>,
    );
    expect(screen.queryByText('还没有消息，发一句话开始')).not.toBeInTheDocument();
    expect(screen.getByTestId('waiting-hint')).toBeInTheDocument();
  });
});
