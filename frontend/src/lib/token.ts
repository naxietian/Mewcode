/** 令牌来源：URL ?token= 优先并落 localStorage，其次 localStorage，都没有返回空串。 */
const KEY = 'mewcode.token';

export function readToken(search: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): string {
  const fromUrl = new URLSearchParams(search).get('token');
  if (fromUrl) {
    try {
      storage.setItem(KEY, fromUrl);
    } catch {
      // 隐私模式写不进：只本次生效
    }
    return fromUrl;
  }
  try {
    return storage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

/** 从地址栏摘掉 token，避免刷新/复制链接泄露。 */
export function stripToken(search: string): string {
  const params = new URLSearchParams(search);
  if (!params.has('token')) return search;
  params.delete('token');
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}