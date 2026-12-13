/**
 * 顶部提示的"闪一下就消失"：设置文本，`ms` 毫秒后清空。
 *
 * <p>只清自己写的文本：期间若被别的提示覆盖（比如"正在重连"），到期时不动它。
 */
export function flashBanner(
  setBanner: (updater: (current: string | null) => string | null) => void,
  text: string,
  ms = 3000,
  schedule: (fn: () => void, ms: number) => void = (fn, delay) => void setTimeout(fn, delay),
): void {
  setBanner(() => text);
  schedule(() => {
    setBanner((current) => (current === text ? null : current));
  }, ms);
}