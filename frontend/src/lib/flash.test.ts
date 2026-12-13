import { describe, expect, it, vi } from 'vitest';
import { flashBanner } from './flash';

function makeState() {
  let value: string | null = null;
  const setBanner = vi.fn((updater: (current: string | null) => string | null) => {
    value = updater(value);
  });
  return { setBanner, get: () => value };
}

describe('flashBanner', () => {
  it('先显示，3 秒后自动清空', () => {
    const s = makeState();
    const timers: Array<() => void> = [];
    flashBanner(s.setBanner, '已导出：C:\\a.md', 3000, (fn) => timers.push(fn));

    expect(s.get()).toBe('已导出：C:\\a.md');
    expect(timers).toHaveLength(1);
    timers[0]!();
    expect(s.get()).toBeNull();
  });

  it('期间被其它提示覆盖时，到期不误清', () => {
    const s = makeState();
    const timers: Array<() => void> = [];
    flashBanner(s.setBanner, '已导出：C:\\a.md', 3000, (fn) => timers.push(fn));

    s.setBanner(() => '连接断开，正在重连…');
    timers[0]!();
    expect(s.get()).toBe('连接断开，正在重连…');
  });
});