import { describe, expect, it } from 'vitest';
import { decodeBytes, encodeBytes, encodeString } from '../lib/base64';

describe('终端 base64', () => {
  it('UTF-8 多字节原样往返', () => {
    const bytes = new TextEncoder().encode('你好，终端\r\n\u001b[31m红\u001b[0m');
    expect(Array.from(decodeBytes(encodeBytes(bytes)))).toEqual(Array.from(bytes));
  });

  it('大块数据分块编码不炸栈', () => {
    const bytes = new Uint8Array(200_000).fill(7);
    expect(decodeBytes(encodeBytes(bytes)).length).toBe(200_000);
  });

  it('字符串输入编码后再解码仍是原串', () => {
    const text = 'git status ✓';
    const bytes = decodeBytes(encodeString(text));
    expect(new TextDecoder().decode(bytes)).toBe(text);
  });
});
