import { BrowserWindow } from 'electron';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * 应用内查看日志：不依赖 Explorer/记事本，安全软件拦 openPath 时也能看。
 * 内容为打开时的快照，重新点菜单即可刷新。
 */
export function showLogWindow(text: string, title: string, parent?: BrowserWindow | null): void {
  const body = `<pre style="white-space:pre-wrap;word-break:break-all;font:12px/1.5 Consolas,monospace;margin:16px;color:#e6e6e6">${escapeHtml(
    text || '(日志为空)',
  )}</pre>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="background:#1e1e1e;color:#e6e6e6">
<div style="position:sticky;top:0;background:#252526;padding:8px 16px;border-bottom:1px solid #333;font:13px Segoe UI">
  <b>${escapeHtml(title)}</b>　<span style="color:#999">快照于打开时；重新点菜单“查看日志”可刷新</span>
</div>
<div id="wrap">${body}</div>
<script>window.scrollTo(0, document.body.scrollHeight);</script>
</body></html>`;
  const win = new BrowserWindow({
    width: 980,
    height: 640,
    title: 'mewcode 日志',
    parent: parent ?? undefined,
    backgroundColor: '#1e1e1e',
    webPreferences: { sandbox: true },
  });
  void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  // 日志窗口不挂应用菜单（父窗口的“文件/视图/后端/帮助”不应出现在这里）。
  win.removeMenu();
}