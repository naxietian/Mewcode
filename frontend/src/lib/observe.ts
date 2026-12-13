/**
 * 观察模式（spec AC-B5 / D 段任务 13）。
 *
 * <p>观察窗只读：URL 带 `observe=1&session=<id>`，前端据此
 * 固定到被观察会话、订阅该会话的 /events、不发任何上行消息。
 * 桌面壳通过 preload 的 `openObserve` 开窗（主进程负责定位与回收），
 * 纯浏览器里退回 `window.open`。
 */

export interface ObserveTarget {
  /** URL 是否声明观察模式。 */
  enabled: boolean;
  /** 被观察的会话 id；没带或声明无效时为 null。 */
  sessionId: string | null;
}

export interface DesktopObserveBridge {
  openObserve?: (sessionId: string) => Promise<{ url: string } | null>;
}

/** 解析 `location.search`（带不带 `?` 都行）。 */
export function parseObserve(search: string): ObserveTarget {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const enabled = params.get('observe') === '1';
  const session = params.get('session');
  const sessionId = session && session.trim() !== '' ? session.trim() : null;
  return { enabled, sessionId: enabled ? sessionId : null };
}

/** 观察窗 URL：令牌走 query（桌面壳加载本地页面，浏览器下载网络看不到 token）。 */
export function observeUrl(baseUrl: string, token: string, sessionId: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  const params = new URLSearchParams({ token, observe: '1', session: sessionId });
  return `${base}/?${params.toString()}`;
}

/**
 * 打开观察窗。
 *
 * <p>返回 `desktop` 表示桌面壳接管；`browser` 表示走了 `window.open`。
 * 参数不合法或桌面壳后端未就绪时抛错，由调用方转成界面提示。
 */
export async function openObserveWindow(
  sessionId: string,
  ctx: { token: string; baseUrl?: string },
): Promise<'desktop' | 'browser'> {
  if (!sessionId || sessionId.trim() === '') throw new Error('会话 id 不能为空');
  const bridge = (globalThis as { mewcodeDesktop?: DesktopObserveBridge }).mewcodeDesktop;
  if (bridge?.openObserve) {
    const result = await bridge.openObserve(sessionId);
    if (!result) throw new Error('桌面壳尚未就绪，稍后再试');
    return 'desktop';
  }
  const base = ctx.baseUrl ?? (typeof window !== 'undefined' ? window.location.origin : '');
  window.open(observeUrl(base, ctx.token, sessionId), '_blank', 'noopener');
  return 'browser';
}
