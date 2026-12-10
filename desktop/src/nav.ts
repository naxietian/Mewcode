/** 窗口导航白名单：只允许回环 HTTP(S)；外链只放行 http(s)。 */
export function isInternalUrl(target: string): boolean {
  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const h = u.hostname.toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
}

/** shell.openExternal 只收 http(s)，避免 file:/自定义协议拉起本地程序。 */
export function isSafeExternalUrl(target: string): boolean {
  try {
    const p = new URL(target).protocol;
    return p === 'http:' || p === 'https:';
  } catch {
    return false;
  }
}