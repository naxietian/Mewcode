import { test, expect } from 'vitest';
import { createRequire } from 'node:module';

// signing.js 是 electron-builder 用 require 加载的 CJS，测试侧用 createRequire 加载同一份实现。
const require = createRequire(import.meta.url);
const { resolveSigningPlan, signCommand, skippedNotice } = require('./signing.js');

test('没有凭据：跳过并给出原因', () => {
  const plan = resolveSigningPlan({});
  expect(plan.mode).toBe('skip');
  expect(plan.reason).toContain('WIN_CSC_LINK');
  expect(signCommand(plan, 'a.exe')).toEqual([]);
  expect(skippedNotice(plan)).toContain('未签名');
});

test('本地 PFX + 密码：生成 signtool argv（带时间戳）', () => {
  const plan = resolveSigningPlan({ WIN_CSC_LINK: 'C:/keys/a.pfx', CSC_KEY_PASSWORD: 'pw' });
  expect(plan.mode).toBe('signtool');
  expect(plan.certPath).toBe('C:/keys/a.pfx');
  expect(signCommand(plan, 'C:/out/a.exe')).toEqual([
    'signtool', 'sign', '/fd', 'SHA256', '/f', 'C:/keys/a.pfx',
    '/p', 'pw', '/tr', 'http://timestamp.digicert.com', '/td', 'SHA256', 'C:/out/a.exe',
  ]);
});

test('有 PFX 没密码：不猜密码，跳过', () => {
  const plan = resolveSigningPlan({ WIN_CSC_LINK: 'C:/keys/a.pfx' });
  expect(plan.mode).toBe('skip');
  expect(plan.reason).toContain('CSC_KEY_PASSWORD');
});

test('file:// 前缀还原成本地路径', () => {
  const plan = resolveSigningPlan({ WIN_CSC_LINK: 'file:///C:/keys/a.pfx', CSC_KEY_PASSWORD: 'pw' });
  expect(plan.mode).toBe('signtool');
  expect(plan.certPath).toBe('C:/keys/a.pfx');
});

test('base64/URL 凭据：说明需先落盘，不静默失败', () => {
  const plan = resolveSigningPlan({ WIN_CSC_LINK: 'https://example.com/a.pfx', CSC_KEY_PASSWORD: 'pw' });
  expect(plan.mode).toBe('skip');
  expect(plan.reason).toContain('本地 PFX');
});
