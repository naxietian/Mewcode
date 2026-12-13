/**
 * 终端帧的字节 ↔ base64（transport.md §10.2/§10.3）。
 *
 * <p>不能直接用 btoa(string)：btoa 只吃 Latin-1，中文/Box 字符会抛。
 * 这里按字节处理，分块避免超长参数（浏览器对 String.fromCharCode 的参数个数有限制）。
 */
export function encodeBytes(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function decodeBytes(text: string): Uint8Array {
  const binary = atob(text ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** TextEncoder 的快捷方式：键盘输入（字符串）→ 字节。 */
export function encodeString(text: string): string {
  return encodeBytes(new TextEncoder().encode(text));
}
