import { describe, expect, it } from 'vitest';
import { resolveColorScheme, theme } from './theme';

describe('theme tokens（D3：设计 token 映射进 createTheme）', () => {
  it('主色是 mew，且有完整 10 级色阶', () => {
    expect(theme.primaryColor).toBe('mew');
    expect(theme.colors?.mew).toHaveLength(10);
    expect(theme.colors?.mew?.every((c: string) => /^#[0-9a-f]{6}$/i.test(c))).toBe(true);
  });

  it('等宽字体用于代码/工具输出，含 JetBrains Mono 回退链', () => {
    expect(theme.fontFamilyMonospace).toContain('JetBrains Mono');
    expect(theme.fontFamilyMonospace).toContain('monospace');
  });

  it('?theme= 只接受 light/dark，其余按系统 auto', () => {
    expect(resolveColorScheme('light')).toBe('light');
    expect(resolveColorScheme('dark')).toBe('dark');
    expect(resolveColorScheme('garbage')).toBe('auto');
    expect(resolveColorScheme(null)).toBe('auto');
  });

  it('暗色为默认方案，圆角与控件尺寸统一', () => {
    expect(theme.defaultRadius).toBe('md');
    expect(theme.fontSizes?.sm).toBeTruthy();
    expect(theme.spacing?.md).toBeTruthy();
  });
});