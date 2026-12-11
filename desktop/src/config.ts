/** 壳的持久化配置：最近项目、窗口几何。纯函数，便于单测；落盘由 main 负责。 */

export interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

export type ThemeSource = 'system' | 'light' | 'dark';

export interface DesktopConfig {
  lastProject: string | null;
  recentProjects: string[];
  window: WindowState;
  themeSource: ThemeSource;
}

export const MAX_RECENT = 5;

export const DEFAULT_WINDOW: WindowState = {
  width: 1280,
  height: 800,
  maximized: false,
};

export const DEFAULT_CONFIG: DesktopConfig = {
  lastProject: null,
  recentProjects: [],
  window: { ...DEFAULT_WINDOW },
  themeSource: 'system',
};

/** 最近项目：去重、最新的排最前、上限 5；空串/非绝对路径丢弃。 */
export function normalizeRecent(projects: string[], last: string | null): string[] {
  const out: string[] = [];
  for (const p of [last, ...projects]) {
    if (!p || !isAbsolute(p)) continue;
    const key = p.toLowerCase();
    if (out.some((x) => x.toLowerCase() === key)) continue;
    out.push(p);
    if (out.length >= MAX_RECENT) break;
  }
  return out;
}

/** 合并磁盘配置与默认值：坏字段回退，不让旧配置把壳卡死。 */
export function mergeConfig(raw: unknown): DesktopConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<DesktopConfig>;
  const lastProject = typeof src.lastProject === 'string' && isAbsolute(src.lastProject) ? src.lastProject : null;
  const recent = Array.isArray(src.recentProjects) ? src.recentProjects.filter((p): p is string => typeof p === 'string') : [];
  const w = (src.window ?? {}) as Partial<WindowState>;
  const width = Number.isFinite(w.width) && (w.width as number) >= 640 ? (w.width as number) : DEFAULT_WINDOW.width;
  const height = Number.isFinite(w.height) && (w.height as number) >= 480 ? (w.height as number) : DEFAULT_WINDOW.height;
  const themeSource: ThemeSource =
    src.themeSource === 'light' || src.themeSource === 'dark' ? src.themeSource : 'system';
  return {
    lastProject,
    recentProjects: normalizeRecent(recent, lastProject),
    themeSource,
    window: {
      width,
      height,
      x: Number.isFinite(w.x) ? (w.x as number) : undefined,
      y: Number.isFinite(w.y) ? (w.y as number) : undefined,
      maximized: Boolean(w.maximized),
    },
  };
}

/** Windows 盘符路径或 POSIX 绝对路径。 */
export function isAbsolute(p: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('/');
}