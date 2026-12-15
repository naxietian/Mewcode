import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { findRecordElement } from './App';
import { Timeline } from './components/Timeline';
import type { Block } from './stores/reduce';

/** 复刻 Mantine 9.9 的 ScrollArea 结构：viewport > content > Stack > 块。 */
function viewportWithRecords(records: number[]): HTMLElement {
  const viewport = document.createElement('div');
  viewport.className = 'mantine-ScrollArea-viewport';
  const content = document.createElement('div');
  content.className = 'mantine-ScrollArea-content';
  const stack = document.createElement('div');
  stack.className = 'mantine-Stack-root';
  for (const record of records) {
    const el = document.createElement('div');
    el.setAttribute('data-record', String(record));
    stack.append(el);
  }
  content.append(stack);
  viewport.append(content);
  return viewport;
}

describe('findRecordElement（搜索跳转按 data-record 定位）', () => {
  it('在 content > Stack 结构里命中目标块，而不是按子节点序号取', () => {
    const viewport = viewportWithRecords([0, 2]);
    const target = viewport.querySelector('[data-record="2"]');
    expect(target).not.toBeNull();
    expect(findRecordElement(viewport, 2)).toBe(target);
    // 旧实现按序号取会拿到整个 Stack（index 0）或 undefined（index ≥1）
    expect(findRecordElement(viewport, 2)).not.toBe(viewport.firstElementChild);
  });

  it('记录不存在（更早或未渲染）返回 null', () => {
    expect(findRecordElement(viewportWithRecords([0, 2]), 5)).toBeNull();
  });

  it('viewport 缺失时返回 null', () => {
    expect(findRecordElement(null, 2)).toBeNull();
  });
});

describe('Timeline 块根节点上的 data-record', () => {
  function block(partial: Partial<Block> & Pick<Block, 'kind'>): Block {
    return { id: partial.id ?? 'x', ...partial } as Block;
  }

  it('有 record 的块带 data-record，无 record 的块不带', () => {
    const { container } = render(
      <MantineProvider env="test">
        <Timeline
          blocks={[
            block({ id: 'u1', kind: 'user', text: '你好', record: 0 }),
            block({ id: 'a1', kind: 'assistant', text: '在', record: 2 }),
            block({ id: 'c1', kind: 'system', text: '无记录块' }),
          ]}
        />
      </MantineProvider>,
    );
    expect(container.querySelectorAll('[data-record]').length).toBe(2);
    const second = container.querySelector('[data-record="2"]');
    expect(second).not.toBeNull();
    expect(second?.getAttribute('data-block-id')).toBe('a1');
  });
});