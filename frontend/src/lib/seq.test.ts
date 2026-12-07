import { describe, expect, it } from 'vitest';
import { SeqTracker } from './seq';

describe('SeqTracker（seq 去重与缺口检测）', () => {
  it('连续 seq 依次接受', () => {
    const t = new SeqTracker();
    expect(t.accept(1)).toBe('accept');
    expect(t.accept(2)).toBe('accept');
    expect(t.lastEventId).toBe(2);
  });

  it('重复帧丢弃，不推进游标', () => {
    const t = new SeqTracker();
    t.accept(1);
    t.accept(2);
    expect(t.accept(2)).toBe('duplicate');
    expect(t.accept(1)).toBe('duplicate');
    expect(t.lastEventId).toBe(2);
  });

  it('跳号报缺口，游标停在上一个连续帧', () => {
    const t = new SeqTracker();
    t.accept(1);
    expect(t.accept(4)).toBe('gap');
    expect(t.lastEventId).toBe(1);
  });

  it('缺口后补发回来的帧重新接上', () => {
    const t = new SeqTracker();
    t.accept(1);
    expect(t.accept(3)).toBe('gap');
    expect(t.accept(2)).toBe('accept');
    expect(t.accept(3)).toBe('accept');
    expect(t.lastEventId).toBe(3);
  });

  it('reset 后从头接受，lastEventId 为空（触发全量重放）', () => {
    const t = new SeqTracker();
    t.accept(9);
    t.reset();
    expect(t.lastEventId).toBeNull();
    expect(t.accept(1)).toBe('accept');
  });
});