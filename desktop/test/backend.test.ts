import { describe, expect, it, vi } from 'vitest';
import { backendUrl, buildSpawnPlan, newToken, pickPort, stopBackend, waitHealthy } from '../src/backend';

describe('backend（主进程纯逻辑）', () => {
  it('newToken 是 32 位十六进制且每次不同', () => {
    const a = newToken();
    const b = newToken();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });

  it('pickPort 返回 1–65535 的端口', async () => {
    const port = await pickPort();
    expect(port).toBeGreaterThan(0);
    expect(port).toBeLessThan(65536);
  });

  it('buildSpawnPlan 注入 jar/端口/令牌，不覆盖原环境变量', () => {
    const plan = buildSpawnPlan({
      jarPath: 'D:\\app\\mewcode.jar',
      port: 4567,
      token: 'abc',
      baseEnv: { PATH: 'x' },
    });
    expect(plan.args).toEqual(['-jar', 'D:\\app\\mewcode.jar', '--remote=:4567']);
    expect(plan.env.MEWCODE_REMOTE_TOKEN).toBe('abc');
    expect(plan.env.PATH).toBe('x');
    expect(backendUrl(4567)).toBe('http://127.0.0.1:4567');
  });

  it('buildSpawnPlan 把 java.io.tmpdir 指到可写目录（终端原生库解压用）', () => {
    const plan = buildSpawnPlan({
      jarPath: 'D:\\app\\mewcode.jar',
      port: 4567,
      token: 'abc',
      userHome: 'D:\\home',
      tempDir: 'D:\\data\\tmp',
    });
    expect(plan.args).toEqual([
      '-Djava.io.tmpdir=D:\\data\\tmp',
      '-Duser.home=D:\\home',
      '-jar',
      'D:\\app\\mewcode.jar',
      '--remote=:4567',
    ]);
  });

  it('waitHealthy 等到 200 才返回', async () => {
    const seen: number[] = [];
    let n = 0;
    await waitHealthy('http://127.0.0.1:1', {
      timeoutMs: 2000,
      intervalMs: 1,
      sleep: async () => undefined,
      fetchImpl: async () => {
        seen.push(n++);
        return { ok: n >= 3, status: n >= 3 ? 200 : 502 };
      },
    });
    expect(seen).toHaveLength(3);
  });

  it('waitHealthy 在子进程提前退出时报错', async () => {
    await expect(
      waitHealthy('http://127.0.0.1:1', {
        timeoutMs: 10_000,
        intervalMs: 1,
        sleep: async () => undefined,
        isAlive: () => false,
      }),
    ).rejects.toThrow('提前退出');
  });

  it('waitHealthy 超时抛错并带最后状态', async () => {
    await expect(
      waitHealthy('http://127.0.0.1:1', {
        timeoutMs: 5,
        intervalMs: 1,
        sleep: async () => undefined,
        fetchImpl: async () => ({ ok: false, status: 500 }),
      }),
    ).rejects.toThrow('未就绪');
  });

  it('Windows 走 taskkill /T，不调 SIGTERM', async () => {
    const killTree = vi.fn();
    const kill = vi.fn();
    await stopBackend({ pid: 42 }, { platform: 'win32', killTree, kill });
    expect(killTree).toHaveBeenCalledWith(42);
    expect(kill).not.toHaveBeenCalled();
  });

  it('Linux 先 SIGTERM，进程不退再 SIGKILL', async () => {
    const signals: Array<string | number | undefined> = [];
    let alive = true;
    await stopBackend(
      { pid: 7 },
      {
        platform: 'linux',
        timeoutMs: 5,
        pollMs: 1,
        kill: (_p, s) => {
          signals.push(s);
          if (s === 'SIGTERM') setTimeout(() => (alive = false), 1);
        },
        isAlive: () => alive,
      },
    );
    expect(signals[0]).toBe('SIGTERM');
  });
});
