/** Electron 壳通过 preload 暴露的导出能力（浏览器里不存在）。 */
export interface DesktopSaveBridge {
  saveFile?: (filename: string, content: string) => Promise<{ saved: boolean; path?: string; error?: string }>;
}

export interface SaveResult {
  saved: boolean;
  path?: string;
  error?: string;
}

/**
 * 保存 Markdown。
 *
 * <p>桌面壳里走主进程保存框 + `fs.writeFile`：Chromium 的下载目录在部分机器上
 * 被 ACL 拒绝（"你没有权限在此位置中保存文件"），走 IPC 就绕开了这个限制。
 * 纯浏览器里退回 `<a download>`。
 */
export async function downloadMarkdown(filename: string, text: string): Promise<SaveResult> {
  const bridge = (globalThis as { mewcodeDesktop?: DesktopSaveBridge }).mewcodeDesktop;
  if (bridge?.saveFile) {
    return bridge.saveFile(filename, text);
  }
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
  return { saved: true };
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