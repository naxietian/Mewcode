/**
 * 后端进程的纯逻辑：端口选择、启动参数/环境、就绪等待、退出回收。
 * 真正 spawn 在 main.ts；这里只留可单测的部分。
 */
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { get as httpGet } from 'node:http';

export interface SpawnPlan {
  args: string[];
  env: NodeJS.ProcessEnv;
}

export interface HealthOptions {
  timeoutMs?: number;
  intervalMs?: number;
  /** 子进程还活着吗？提前退出时返回 false，waitHealthy 立刻报错而不是等满超时。 */
  isAlive?: () => boolean;
  fetchImpl?: (url: string) => Promise<{ ok: boolean; status: number }>;
  sleep?: (ms: number) => Promise<void>;
}

export interface StopOptions {
  timeoutMs?: number;
  platform?: NodeJS.Platform;
  /** 注入点：Windows 用 taskkill /T；测试里替换成记录调用。 */
  killTree?: (pid: number) => void;
  kill?: (pid: number, signal?: NodeJS.Signals | number) => void;
  /** 等进程退出的轮询间隔。 */
  pollMs?: number;
  isAlive?: () => boolean;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 健康检查走 node:http，而不是全局 fetch：
 * Electron 主进程的 fetch 在部分机器上会带上系统代理，127.0.0.1 被代理转发后恒失败。
 */
function httpHealth(url: string): Promise<{ ok: boolean; status: number }> {
  return new Promise((resolve, reject) => {
    const req = httpGet(url, (res) => {
      res.resume();
      resolve({ ok: res.statusCode === 200, status: res.statusCode ?? 0 });
    });
    req.setTimeout(2000, () => req.destroy(new Error('health check timeout')));
    req.on('error', reject);
  });
}

/** 32 位十六进制，一次一换；同步生成，避免启动竞态。 */
export function newToken(): string {
  return randomBytes(16).toString('hex');
}

/** 取一个当前空闲的回环端口（listen 0 → 系统分配 → 立即关闭）；失败重试一次。 */
export async function pickPort(host = '127.0.0.1'): Promise<number> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await pickPortOnce(host);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('no free port');
}

function pickPortOnce(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error('no port assigned'))));
    });
  });
}

export function buildSpawnPlan(opts: {
  jarPath: string;
  port: number;
  token: string;
  baseEnv?: NodeJS.ProcessEnv;
  /** 后端 user.home：配置/会话/记忆都落在这个目录下，用来绕开被锁的用户目录。 */
  userHome?: string;
  /**
   * 后端的 java.io.tmpdir。
   * 现场机器上安全软件会拦 Electron/JVM 写用户目录（含 %TEMP%），
   * pty4j/JNA 启动终端时要把 jnidispatch.dll / winpty-agent.exe 解到临时目录，
   * 解压失败终端就直接不可用。这里固定到一个已通过写探测的目录。
   */
  tempDir?: string;
}): SpawnPlan {
  const env: NodeJS.ProcessEnv = { ...(opts.baseEnv ?? process.env), MEWCODE_REMOTE_TOKEN: opts.token };
  const args = ['-jar', opts.jarPath, `--remote=:${opts.port}`];
  if (opts.userHome) args.unshift(`-Duser.home=${opts.userHome}`);
  if (opts.tempDir) args.unshift(`-Djava.io.tmpdir=${opts.tempDir}`);
  return { args, env };
}

export function backendUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** 轮询 /healthz，直到 200；子进程退出或超时则抛错。 */
export async function waitHealthy(
  baseUrl: string,
  opts: HealthOptions = {},
): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const intervalMs = opts.intervalMs ?? 250;
  const fetchImpl = opts.fetchImpl ?? ((url: string) => httpHealth(url));
  const sleep = opts.sleep ?? defaultSleep;
  const isAlive = opts.isAlive ?? (() => true);
  const deadline = Date.now() + timeoutMs;
  let lastError = '';

  while (Date.now() < deadline) {
    if (!isAlive()) throw new Error(`后端进程提前退出：${lastError || '无输出'}`);
    try {
      const res = await fetchImpl(`${baseUrl}/healthz`);
      if (res.ok || res.status === 200) return;
      lastError = `HTTP ${res.status}`;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
    await sleep(intervalMs);
  }
  throw new Error(`后端 ${timeoutMs}ms 内未就绪（最后一次：${lastError || '无响应'}）`);
}

/** 先礼后兵：SIGTERM → 5s → kill；Windows 直接 taskkill /T /F。 */
export async function stopBackend(child: { pid?: number }, opts: StopOptions = {}): Promise<void> {
  const pid = child.pid;
  if (!pid) return;
  const platform = opts.platform ?? process.platform;
  const timeoutMs = opts.timeoutMs ?? 5_000;
  const pollMs = opts.pollMs ?? 100;
  const killTree = opts.killTree ?? ((p: number) => {
    // 延迟 require，避免测试加载 child_process 副作用
    const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
    execFileSync('taskkill', ['/PID', String(p), '/T', '/F'], { stdio: 'ignore' });
  });
  const kill = opts.kill ?? ((p: number, sig?: NodeJS.Signals | number) => process.kill(p, sig));
  const isAlive = opts.isAlive ?? (() => true);

  if (platform === 'win32') {
    try {
      killTree(pid);
    } catch {
      /* 进程可能已退出 */
    }
    return;
  }

  try {
    kill(pid, 'SIGTERM');
  } catch {
    return;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive()) return;
    await defaultSleep(pollMs);
  }
  try {
    kill(pid, 'SIGKILL');
  } catch {
    /* 已退出 */
  }
}
