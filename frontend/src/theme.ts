import { createTheme, type MantineColorsTuple } from '@mantine/core';

/**
 * 设计 token 映射（spec D3）：Mantine 的语义 token 对齐 mewcode 的视觉语言。
 * 只在这里定义一次；组件里用 var(--mantine-color-*) 或 theme 取值，不写字面量颜色。
 */
const mew: MantineColorsTuple = [
  '#e6fcf5',
  '#c3fae8',
  '#96f2d7',
  '#63e6be',
  '#38d9a9',
  '#20c997',
  '#12b886',
  '#0ca678',
  '#099268',
  '#087f5b',
];

export const theme = createTheme({
  primaryColor: 'mew',
  colors: { mew },
  defaultRadius: 'md',
  fontSizes: {
    xs: '0.75rem',
    sm: '0.875rem',
    md: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
  },
  spacing: {
    xs: '0.5rem',
    sm: '0.75rem',
    md: '1rem',
    lg: '1.5rem',
    xl: '2rem',
  },
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  fontFamilyMonospace:
    '"JetBrains Mono", "Fira Code", "Cascadia Code", Consolas, "Courier New", monospace',
  headings: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    sizes: {
      h1: { fontSize: '1.5rem', lineHeight: '1.9rem', fontWeight: '600' },
      h2: { fontSize: '1.25rem', lineHeight: '1.6rem', fontWeight: '600' },
      h3: { fontSize: '1.125rem', lineHeight: '1.45rem', fontWeight: '600' },
    },
  },
});
export type AppColorScheme = 'light' | 'dark' | 'auto';

/** ?theme=light|dark 可强制；缺省按系统（Mantine auto → prefers-color-scheme）。 */
export function resolveColorScheme(raw: string | null | undefined): AppColorScheme {
  return raw === 'light' || raw === 'dark' ? raw : 'auto';
}
