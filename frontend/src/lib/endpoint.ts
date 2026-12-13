/**
 * 后端端点：浏览器与 Electron 都加载 http://127.0.0.1:<port>，
 * 所以直接用 location 拼 ws(s)://，和 Connection 保持同一套规则（transport.md §4）。
 */
export function wsUrl(path: string, token: string): string {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${window.location.host}${path}?token=${encodeURIComponent(token)}`;
}
