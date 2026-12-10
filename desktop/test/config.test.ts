import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, MAX_RECENT, mergeConfig, normalizeRecent } from '../src/config';

describe('config（壳配置）', () => {
  it('空/坏配置回退默认值', () => {
    expect(mergeConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(mergeConfig({ lastProject: 42, window: { width: 10 } }).window.width).toBe(1280);
  });

  it('最近项目去重、最新在前、上限 5', () => {
    const list = Array.from({ length: 8 }, (_, i) => `D:\\proj${i}`);
    const out = normalizeRecent(list, 'D:\\proj7');
    expect(out[0]).toBe('D:\\proj7');
    expect(out).toHaveLength(MAX_RECENT);
    expect(new Set(out.map((s) => s.toLowerCase())).size).toBe(out.length);
  });

  it('相对路径/空串丢弃', () => {
    expect(normalizeRecent(['relative', '', 'D:\\ok'], null)).toEqual(['D:\\ok']);
  });

  it('lastProject 会随最近项目保存并去重', () => {
    const cfg = mergeConfig({ lastProject: 'D:\\a', recentProjects: ['D:\\a', 'D:\\b'] });
    expect(cfg.recentProjects).toEqual(['D:\\a', 'D:\\b']);
    expect(cfg.lastProject).toBe('D:\\a');
  });

  it('themeSource 非法值回退 system，合法值保留', () => {
    expect(mergeConfig({ themeSource: 'light' }).themeSource).toBe('light');
    expect(mergeConfig({ themeSource: 'dark' }).themeSource).toBe('dark');
    expect(mergeConfig({ themeSource: 'garbage' }).themeSource).toBe('system');
  });

  it('窗口坐标非法时回退为 undefined', () => {
    const cfg = mergeConfig({ window: { width: 1280, height: 800, x: Number.NaN, y: 'x', maximized: true } });
    expect(cfg.window.x).toBeUndefined();
    expect(cfg.window.maximized).toBe(true);
  });
});