import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { SearchPanel, type SearchFn } from './SearchPanel';
import type { SearchHit } from '../types/protocol';

const hit: SearchHit = {
  sessionId: 's1-abcdefgh',
  title: '会话一',
  mtime: 1730000000000,
  matches: [{ role: 'user', snippet: '请把改动回滚掉', record: 3 }],
};

function renderPanel(search: SearchFn = vi.fn(async () => [hit])) {
  const onOpen = vi.fn();
  render(
    <MantineProvider env="test">
      <SearchPanel onOpen={onOpen} search={search} />
    </MantineProvider>,
  );
  return { onOpen, search };
}

function typeQuery(value: string) {
  fireEvent.change(screen.getByPlaceholderText('搜索历史消息'), { target: { value } });
}

/** 推进防抖计时器并让请求的 Promise 结算。 */
async function advance(ms = 300) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('SearchPanel（跨会话搜索）', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('输入防抖后展示结果，点击回调命中', async () => {
    const { onOpen, search } = renderPanel();
    typeQuery('回滚');
    // 防抖窗口内不发请求
    expect(search).not.toHaveBeenCalled();
    await advance();
    expect(search).toHaveBeenCalledWith('回滚');
    // 会话标题、会话 id 前 8 位、关键词高亮
    expect(screen.getByText('会话一')).toBeInTheDocument();
    expect(screen.getByText('s1-abcde')).toBeInTheDocument();
    expect(screen.getByText('回滚').tagName).toBe('MARK');
    fireEvent.click(screen.getByText('回滚'));
    expect(onOpen).toHaveBeenCalledWith(hit, hit.matches[0]);
  });

  it('空关键词不请求，无结果给空态', async () => {
    const { search } = renderPanel(vi.fn(async () => []));
    await advance(1000);
    expect(search).not.toHaveBeenCalled();
    expect(screen.queryByText('没有匹配的消息')).not.toBeInTheDocument();

    // 只有空白也算空关键词
    typeQuery('   ');
    await advance(1000);
    expect(search).not.toHaveBeenCalled();

    typeQuery('不存在的词');
    await advance();
    expect(search).toHaveBeenCalledTimes(1);
    expect(screen.getByText('没有匹配的消息')).toBeInTheDocument();
  });

  it('乱序返回时只采用最新一次请求的结果', async () => {
    let finishOld: (hits: SearchHit[]) => void = () => undefined;
    const oldRequest = new Promise<SearchHit[]>((resolve) => {
      finishOld = resolve;
    });
    const newHit: SearchHit = {
      sessionId: 's2-newone',
      title: '新会话',
      mtime: 2,
      matches: [{ role: 'assistant', snippet: '新的命中', record: 1 }],
    };
    const search = vi
      .fn<SearchFn>()
      .mockImplementationOnce(() => oldRequest)
      .mockResolvedValueOnce([newHit]);
    renderPanel(search);

    typeQuery('旧');
    await advance();
    typeQuery('新');
    await advance();
    expect(screen.getByText('新会话')).toBeInTheDocument();

    // 旧请求晚到：不能覆盖新结果
    await act(async () => {
      finishOld([hit]);
      await Promise.resolve();
    });
    expect(screen.getByText('新会话')).toBeInTheDocument();
    expect(screen.queryByText('会话一')).not.toBeInTheDocument();
  });

  it('请求失败显示错误文案，但不清空已有结果', async () => {
    const search = vi
      .fn<SearchFn>()
      .mockResolvedValueOnce([hit])
      .mockRejectedValueOnce(new Error('boom'));
    renderPanel(search);

    typeQuery('回滚');
    await advance();
    expect(screen.getByText('会话一')).toBeInTheDocument();

    typeQuery('回滚2');
    await advance();
    expect(screen.getByTestId('search-error')).toHaveTextContent('boom');
    // 旧结果保留，仍可点击跳转
    expect(screen.getByText('会话一')).toBeInTheDocument();
  });
});