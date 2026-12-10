import { describe, expect, it } from 'vitest';
import { isInternalUrl, isSafeExternalUrl } from '../src/nav';

describe('isInternalUrl', () => {
  it('accepts loopback http(s) on any port', () => {
    expect(isInternalUrl('http://127.0.0.1:18888/?token=abc')).toBe(true);
    expect(isInternalUrl('http://localhost:5173/')).toBe(true);
    expect(isInternalUrl('http://[::1]:18888/')).toBe(true);
  });

  it('rejects prefix tricks and non-http schemes', () => {
    expect(isInternalUrl('http://127.0.0.1:8080@evil.example/')).toBe(false);
    expect(isInternalUrl('http://127.0.0.1.evil.example/')).toBe(false);
    expect(isInternalUrl('https://evil.example/')).toBe(false);
    expect(isInternalUrl('file:///C:/Windows/win.ini')).toBe(false);
    expect(isInternalUrl('javascript:alert(1)')).toBe(false);
    expect(isInternalUrl('not a url')).toBe(false);
  });
});

describe('isSafeExternalUrl', () => {
  it('allows only http(s)', () => {
    expect(isSafeExternalUrl('https://example.com/a')).toBe(true);
    expect(isSafeExternalUrl('http://example.com')).toBe(true);
    expect(isSafeExternalUrl('file:///C:/Windows/win.ini')).toBe(false);
    expect(isSafeExternalUrl('ms-settings:privacy')).toBe(false);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
  });
});