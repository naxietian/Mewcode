#!/usr/bin/env node
/**
 * 后端进程冒烟（accept-m2 用）：不在 Electron 里跑，只验证 main.ts 依赖的四个纯逻辑点。
 * 用法：node desktop/scripts/smoke-backend.js <win-unpacked 目录>
 * 断言：端口不冲突 / 健康检查 / 令牌门禁 / 树杀后端口关闭。
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const b = require('../dist/backend.js');

const rawExeDir = process.argv[2];
if (!rawExeDir) {
  console.error('usage: node smoke-backend.js <win-unpacked>');
  process.exit(2);
}
// 后端进程会切到临时工作目录，路径必须先转绝对。
const exeDir = path.resolve(rawExeDir);
const java = path.join(exeDir, 'resources', 'runtime', 'bin', 'java.exe');
const jar = path.join(exeDir, 'resources', 'mewcode.jar');
for (const p of [java, jar]) {
  if (!fs.existsSync(p)) {
    console.error(`FAIL: 缺少 ${p}`);
    process.exit(1);
  }
}

let child = null;
const ok = (m) => console.log(`OK: ${m}`);
const fail = (m) => {
  console.error(`FAIL: ${m}`);
  process.exitCode = 1;
};

async function get(url, token, ms = 3000) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  return fetch(url, { headers, signal: AbortSignal.timeout(ms) });
}

(async () => {
  try {
    // 1) 端口选择器：两次调用必须拿到两个不同的空闲端口
    const [p1, p2] = await Promise.all([b.pickPort(), b.pickPort()]);
    if (!(p1 > 0 && p1 < 65536 && p2 > 0 && p2 < 65536 && p1 !== p2)) {
      fail(`pickPort 结果异常: ${p1}, ${p2}`);
    } else {
      ok(`pickPort 两次不同端口: ${p1}, ${p2}`);
    }

    // 2) 令牌格式
    const token = b.newToken();
    if (!/^[0-9a-f]{32}$/.test(token)) fail(`newToken 格式异常: ${token}`);
    else ok('newToken 32 位 hex');

    // 3) 起后端 → 健康检查 → 令牌门禁
    const port = p1;
    const base = b.backendUrl(port);
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'mwc-smoke-'));
    // 后端启动要求项目里有 .mewcode/config.yaml；给一份不含真实 Key 的最小配置。
    fs.mkdirSync(path.join(project, '.mewcode'), { recursive: true });
    fs.writeFileSync(
      path.join(project, '.mewcode', 'config.yaml'),
      [
        'providers:',
        '  - name: smoke',
        '    protocol: openai',
        '    base_url: https://api.deepseek.com/v1',
        '    api_key: sk-smoke-not-real',
        '    model: deepseek-chat',
        'permission_mode: default',
        '',
      ].join('\n'),
      'utf8',
    );
    const t0 = Date.now();
    child = spawn(java, ['-jar', jar, `--remote=:${port}`], {
      cwd: project,
      env: { ...process.env, MEWCODE_REMOTE_TOKEN: token, MEWCODE_PROJECT: project },
      stdio: 'ignore',
      windowsHide: true,
    });
    await b.waitHealthy(base, { timeoutMs: 45000 });
    ok(`健康检查通过，用时 ${Date.now() - t0}ms`);

    const h = await get(`${base}/healthz`, token);
    if (h.status !== 200) fail(`/healthz 带令牌应为 200，实际 ${h.status}`);
    else ok('/healthz 200');

    const noTok = await get(`${base}/sessions`);
    if (noTok.status !== 401) fail(`/sessions 无令牌应为 401，实际 ${noTok.status}`);
    else ok('/sessions 无令牌 401');

    const withTok = await get(`${base}/sessions`, token);
    const list = await withTok.json();
    if (withTok.status !== 200 || !Array.isArray(list)) fail(`/sessions 带令牌应返回数组，实际 ${withTok.status}`);
    else ok(`/sessions 带令牌 200（${list.length} 条会话）`);

    // 4) 树杀后端口必须关闭
    const pid = child.pid;
    await b.stopBackend(child, { timeoutMs: 5000 });
    child = null;
    await new Promise((r) => setTimeout(r, 800));
    let closed = false;
    try {
      await get(`${base}/healthz`, token, 1200);
    } catch {
      closed = true;
    }
    if (!closed) fail(`stopBackend 后 ${base} 仍可访问（java pid ${pid}）`);
    else ok('stopBackend 树杀后端口关闭');
  } catch (e) {
    fail(e && e.message ? e.message : String(e));
  } finally {
    if (child) {
      try {
        await b.stopBackend(child, { timeoutMs: 3000 });
      } catch {
        /* ignore */
      }
    }
  }
  process.exit(process.exitCode || 0);
})();