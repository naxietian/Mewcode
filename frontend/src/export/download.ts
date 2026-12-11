/** 把 Markdown 作为文件下载；浏览器与 Electron 壳同一路径（不依赖 preload/IPC）。 */
export function downloadMarkdown(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 生成文件名：`<标题>-YYYYMMDD-HHmm.md`，去掉 Windows 非法字符。 */
export function exportFilename(title: string | undefined, at: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const safe = (title ?? '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return `${safe || 'mewcode'}-${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}.md`;
}