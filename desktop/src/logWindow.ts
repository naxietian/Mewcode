import { BrowserWindow, nativeTheme } from 'electron';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * 应用内查看日志：不依赖 Explorer/记事本，安全软件拦 openPath 时也能看。
 * 内容为打开时的快照，重新点菜单即可刷新。
 * 浅/深色跟随 nativeTheme（media query 会随 themeSource 变化）。
 */
export function showLogWindow(text: string, title: string, parent?: BrowserWindow | null): void {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; --bg:#ffffff; --fg:#1f2328; --bar:#f1f3f5; --border:#dee2e6; --muted:#868e96; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#1e1e1e; --fg:#e6e6e6; --bar:#252526; --border:#333333; --muted:#999999; }
  }
  body { margin:0; background:var(--bg); color:var(--fg); }
  .bar { position:sticky; top:0; background:var(--bar); padding:8px 16px; border-bottom:1px solid var(--border); font:13px "Segoe UI", sans-serif; }
  .muted { color:var(--muted); }
  pre { white-space:pre-wrap; word-break:break-all; font:12px/1.5 Consolas, monospace; margin:16px; }
</style></head><body>
<div class="bar"><b>${escapeHtml(title)}</b>　<span class="muted">快照于打开时；重新点菜单“查看日志”可刷新</span></div>
<pre>${escapeHtml(text || '(日志为空)')}</pre>
<script>window.scrollTo(0, document.body.scrollHeight);</script>
</body></html>`;
  const win = new BrowserWindow({
    width: 980,
    height: 640,
    title: 'mewcode 日志',
    parent: parent ?? undefined,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#ffffff',
    webPreferences: { sandbox: true },
  });
  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  // 日志窗口不挂应用菜单（父窗口的“文件/视图/后端/帮助”不应出现在这里）。
  win.removeMenu();
}