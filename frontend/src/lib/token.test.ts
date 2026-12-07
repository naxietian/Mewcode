import { describe, expect, it } from 'vitest';
import { readToken, stripToken } from './token';

function memStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
  };
}

describe('token（URL 优先，落 localStorage）', () => {
  it('URL 带 token 时采用并持久化', () => {
    const s = memStorage();
    expect(readToken('?token=abc', s)).toBe('abc');
    expect(s.getItem('mewcode.token')).toBe('abc');
  });

  it('URL 没有时回退 localStorage', () => {
    const s = memStorage();
    s.setItem('mewcode.token', 'stored');
    expect(readToken('', s)).toBe('stored');
  });

  it('都没有返回空串，不抛错', () => {
    expect(readToken('', memStorage())).toBe('');
  });

  it('stripToken 只摘 token，保留其他参数', () => {
    expect(stripToken('?token=abc&x=1')).toBe('?x=1');
    expect(stripToken('?token=abc')).toBe('');
    expect(stripToken('')).toBe('');
  });
});