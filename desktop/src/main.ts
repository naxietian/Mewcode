/**
 * 主进程：单实例 → 读配置 → 起后端（空闲端口 + 注入令牌）→ 等 /healthz → 开会话窗口。
 * 退出时先关后端再退；静态页与数据面都来自本机 jar，壳不碰协议。
 */
import { app, BrowserWindow, clipboard, dialog, Menu, nativeTheme, shell } from 'electron';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { promises as fsp } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { backendUrl, buildSpawnPlan, newToken, pickPort, stopBackend, waitHealthy } from './backend';
import { DEFAULT_CONFIG, type DesktopConfig, mergeConfig, normalizeRecent } from './config';
import { createWindow } from './window';
import { createObserveWindow, observeUrl } from './observe';
import { buildMenu } from './menu';
import { createTray } from './tray';
import { registerIpc } from './ipc';
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_PROTOCOL,
  defaultWorkspace,
  hasProviderConfig,
  maskKey,
  readProviderConfig,
  validateSetup,
  writeUserConfig,
  type SetupValues,
} from './setup';
import { showSetupWindow } from './setupWindow';
import { showLogWindow } from './logWindow';

// AUMID 与 electron-builder 的 appId 一致，通知/快捷方式才能归到同一个应用名下。
app.setName('mewcode');
app.setAppUserModelId('com.mewcode.desktop');

interface Backend {
  child: ChildProcess | null;
  port: number;
  token: string;
  url: string;
  starting: boolean;
}

const backend: Backend = { child: null, port: 0, token: '', url: '', starting: false };
const trace = (m: string): void => {
  try {
    appendFileSync(join(process.env.TEMP ?? '.', 'mewcode-trace.log'), `${new Date().toISOString()} ${m}\n`);
  } catch {
    /* ignore */
  }
};
trace(`boot argv=${process.argv.slice(1).join(' ')}`);
let config: DesktopConfig = { ...DEFAULT_CONFIG };
let mainWindow: BrowserWindow | null = null;
/** 观察窗：只读、临时级联、不持久化几何；主窗退出时一并销毁。 */
const observeWindows = new Set<BrowserWindow>();
let tray: Electron.Tray | null = null;
const BUILD_STAMP = '2026-12-10 17:05 exeico+aumid';

let quitting = false;
/** 主窗口是否已建出来：首启设置窗关闭时 window-all-closed 不能把应用退掉。 */
let mainWindowReady = false;
/** 主动停后端（重启/切换项目/改 Key）时置 true，避免把"预期退出"当成崩溃弹窗。 */
let expectingExit = false;
/** 重启串行化：连点两次重启时第二次等第一次完成，避免第一个等待被杀的子进程。 */
let restartGate: Promise<void> = Promise.resolve();
let runtimeHome: RuntimeHome = { dir: '', redirected: false };

interface RuntimeHome {
  dir: string;
  redirected: boolean;
}

/**
 * 配置/会话的 home 目录。现场出现过连 `%USERPROFILE%\.mewcode` 和
 * `%LOCALAPPDATA%\mewcode-home` 都写不进去（安全软件/受控文件夹访问拦 Electron），
 * 所以按"用户目录 → 本地应用数据 → 程序目录旁 → TEMP"逐级探测，第一个可写的胜出，
 * 再用 `-Duser.home` 让 jar 把配置/记忆/会话都放过去。
 */
function resolveRuntimeHome(): RuntimeHome {
  const candidates = [
    // 显式覆盖（免安装目录的启动器会指到仓库 .cache/mewcode-home）：
    // electron-builder 每次重打包都会清空 win-unpacked，home 放在里面就得重走设置向导。
    ...(process.env.MEWCODE_HOME ? [process.env.MEWCODE_HOME] : []),
    app.getPath('home'),
    join(process.env.LOCALAPPDATA ?? app.getPath('temp'), 'mewcode-home'),
    join(dirname(process.execPath), 'data'),
    join(process.env.TEMP ?? app.getPath('temp'), 'mewcode-home'),
  ].filter(Boolean);
  for (const [i, dir] of candidates.entries()) {
    try {
      const store = join(dir, '.mewcode');
      mkdirSync(store, { recursive: true });
      const probe = join(store, `.write-probe-${process.pid}`);
      writeFileSync(probe, 'ok');
      unlinkSync(probe);
      return { dir, redirected: i > 0 };
    } catch {
      /* 试下一个 */
    }
  }
  // 全都不行就保持用户目录：后端会明确报"配置写不进去"，比静默改路径好排查。
  return { dir: app.getPath('home'), redirected: false };
}

// 用户目录用 LOCALAPPDATA：现场的 %APPDATA%\mewcode-desktop 上出现过
// "Lock file can not be created! Error code: 5"（Roaming 被 Defender/同步工具锁住时常见），
// 会把单实例锁和日志一起搞死。Local 只在本机，避开同步目录。
// 更糟的情况是本机 %LOCALAPPDATA%\mewcode-desktop 的 ACL 只给了 Administrators 写权限
// （普通用户只有读执行），Chromium 建不了单实例锁 → 窗口永远不出现。所以先做一次写探测，
// 不可写就退到 %TEMP% 下（TEMP 一定可写，否则连系统都跑不起来）。
function writable(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
    const probe = join(dir, `.write-probe-${process.pid}`);
    writeFileSync(probe, 'ok');
    unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function pickUserDataRoot(): string {
  // 现场机器的安全软件会拦 Electron 写整个用户目录（含 %TEMP%），所以 userData 也要有
  // "程序目录旁"兜底，否则日志、窗口尺寸、lastProject 全部静默丢在不可写路径里。
  const candidates = [
    join(process.env.LOCALAPPDATA ?? '', 'mewcode-desktop'),
    join(dirname(process.execPath), 'data', 'userdata'),
    join(process.env.TEMP ?? '.', 'mewcode-desktop-data'),
  ].filter((p) => p && !p.startsWith('mewcode-desktop/'));

  for (const dir of candidates) {
    if (writable(dir)) return dir;
  }
  return candidates[0]!;
}

try {
  const override = process.env.MEWCODE_USER_DATA;
  if (override) {
    mkdirSync(override, { recursive: true });
    app.setPath('userData', resolve(override));
  } else {
    app.setPath('userData', pickUserDataRoot());
  }
} catch (e) {
  // 覆盖目录不可写（例如 MEWCODE_USER_DATA 指到 ACL 坏掉的 %TEMP%）时，退回写探测选出的目录；
  // 否则会落回默认的 %APPDATA%<name>，Chromium 单实例锁报 error 5，窗口根本起不来。
  console.error('userData override failed:', e);
  try {
    app.setPath('userData', pickUserDataRoot());
  } catch {
    /* 保持默认 */
  }
}

// 虚拟机和远程桌面里 GPU 进程常拉不起来（error_code=18 → FATAL 直接退出）。
// 这个界面不需要 GPU，启动前统一关硬件加速，走软件渲染。
app.disableHardwareAcceleration();
// 本机 Chromium 沙箱起不来（GPU/沙箱 error_code=18，进程以 0x80000003 退出）——dev 脚本早已带
// --no-sandbox，打包版没有命令行入口，这里原生重启一次补上。页面只加载回环 UI、不加载外部内容；
// 需要恢复强沙箱的机器设 MEWCODE_SANDBOX=1。
if (process.env.MEWCODE_SANDBOX !== '1' && !process.argv.includes('--no-sandbox')) {
  app.relaunch({ args: process.argv.slice(1).concat('--no-sandbox') });
  app.exit(0);
}
// 本机代理软件常把 127.0.0.1 也走了代理，导致窗口加载本机 UI 失败；壳只访问回环，直连即可。
app.commandLine.appendSwitch('no-proxy-server');
// 虚拟机和远程桌面里 GPU 进程可能拉不起来（error_code=18 → FATAL）。默认关 GPU；
// 可用 MEWCODE_GPU_SWITCHES 覆盖（逗号分隔的 Chromium 开关，调试不同机器用）。
const gpuSwitches = (process.env.MEWCODE_GPU_SWITCHES ?? 'disable-gpu,disable-gpu-compositing').split(',').filter(Boolean);
for (const name of gpuSwitches) app.commandLine.appendSwitch(name);
logLine('main', `boot switches=${gpuSwitches.join('|')} runAsNode=${process.env.ELECTRON_RUN_AS_NODE ?? ''} argv=${process.argv.slice(1).join(' ')}`);

// 启动早期崩溃也要留痕：主进程异常先写日志、同步杀掉后端进程树再退出，
// 否则异常退出会留下 java.exe 占着会话库（见 00-progress「后端孤儿进程」）。
process.on('uncaughtException', (e) => {
  try {
    const dir = join(app.getPath('userData'), 'logs');
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'crash.log'), `${new Date().toISOString()} ${e.stack ?? e.message}\n`);
  } catch {
    /* ignore */
  }
  const pid = backend.child?.pid;
  if (pid) {
    try {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
    } catch {
      /* ignore */
    }
  }
  app.exit(1);
});
process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
  logLine('main', `unhandled rejection: ${msg}`);
});

const single = app.requestSingleInstanceLock();
logLine('main', `single=${single}`);
if (!single) {
  // 第二个实例：已有实例持有锁 → 由它聚焦窗口，自己退出（AC-E8）。
  // 例外：MEWCODE_ALLOW_MULTI=1 允许再开一个窗口，仅用于开发排查。
  logLine('main', 'single-instance lock unavailable; another instance owns it');
  if (process.env.MEWCODE_ALLOW_MULTI !== '1' || app.isPackaged) {
    app.exit(0);
  } else {
    logLine('main', 'MEWCODE_ALLOW_MULTI=1: continuing as a second window');
  }
}

app.on('second-instance', () => {
  showMainWindow();
});

function userData(...parts: string[]): string {
  return join(app.getPath('userData'), ...parts);
}

function logsDir(): string {
  // 日志优先放用户数据目录（已通过写探测），TEMP 在部分机器上指向沙箱目录、写不进去。
  const dir = join(app.getPath('userData'), 'logs');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** 取仍然存活的窗口；窗口已关（关闭即退出）时返回 null，调用方决定要不要重开。 */
function liveWindow(): BrowserWindow | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;
  return BrowserWindow.getAllWindows().find((w) => !w.isDestroyed()) ?? null;
}

/** 托盘/第二实例的"显示窗口"：有就聚焦，没有就按现有后端状态重开（不重复 spawn）。 */
function showMainWindow(): void {
  const win = liveWindow();
  if (!win) {
    void startBackend();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/**
 * 打开只读观察窗：挂到指定会话（后端 `GET /events?session=`），不抢主窗焦点语义。
 * 返回窗口 URL 供前端日志/回退使用；后端未就绪时返回 null。
 */
function openObserveWindow(sessionId: string): { url: string } | null {
  if (!backend.url || !backend.token) return null;
  const win = liveWindow();
  const bounds = win ? win.getBounds() : { x: 80, y: 80, width: 1280, height: 800 };
  const url = observeUrl({ baseUrl: backend.url, token: backend.token, sessionId });
  const observe = createObserveWindow(
    { baseUrl: backend.url, token: backend.token, sessionId },
    bounds,
    {
      preloadPath: join(__dirname, 'preload.js'),
      onExternal: (target) => void shell.openExternal(target),
    },
  );
  observeWindows.add(observe);
  observe.on('closed', () => {
    observeWindows.delete(observe);
    logLine('main', `observe window closed session=${sessionId}`);
  });
  logLine('main', `observe window opened session=${sessionId}`);
  return { url };
}

/** 打开日志目录；openPath 被安全软件拦截时依次退回 explorer / 复制路径。 */
function openLogsFolder(): void {
  const dir = logsDir();
  logLine('main', 'logs open requested');
  const file = join(dir, 'main.log');
  if (!existsSync(file)) writeFileSync(file, '');
  void shell.openPath(dir).then((err) => {
    if (!err) return;
    logLine('main', `openPath failed: ${err}`);
    try {
      spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
      return;
    } catch {
      /* 继续退回对话框 */
    }
    void dialog
      .showMessageBox({
        type: 'info',
        title: '日志目录',
        message: '系统不允许自动打开资源管理器，已为你准备好路径',
        detail: dir,
        buttons: ['复制路径', '关闭'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((r) => {
        if (r.response === 0) clipboard.writeText(dir);
      });
  });
}

/** 应用内日志快照：不依赖 Explorer/记事本。 */
function showLogsInApp(): void {
  const dir = logsDir();
  const parts: string[] = [];
  for (const name of ['main.log', 'backend.log']) {
    try {
      const text = readFileSync(join(dir, name), 'utf8');
      parts.push(`===== ${name} =====\n${text.slice(-20000)}`);
    } catch {
      parts.push(`===== ${name} =====\n(无)`);
    }
  }
  showLogWindow(parts.join('\n\n'), 'mewcode 日志（main/backend 尾部 20KB）', mainWindow);
}

function logLine(scope: string, text: string): void {
  const line = `${new Date().toISOString()} ${text}\n`;
  try {
    appendFileSync(join(logsDir(), `${scope}.log`), line);
  } catch {
    /* 日志失败不影响主流程 */
  }
  // 双写临时目录：用户目录不可写时，这是唯一能证明"JS 到底跑到哪"的痕迹。
  try {
    appendFileSync(join(process.env.TEMP ?? '.', 'mewcode-desktop-boot.log'), line);
  } catch {
    /* ignore */
  }
}

function loadConfig(): DesktopConfig {
  try {
    return mergeConfig(JSON.parse(readFileSync(userData('config.json'), 'utf8')));
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(next: DesktopConfig): void {
  config = next;
  try {
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(userData('config.json'), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* 写配置失败不致命 */
  }
}

function jarPath(): string {
  const dev = join(app.getAppPath(), '..', 'build', 'libs', 'mewcode.jar');
  return app.isPackaged ? join(process.resourcesPath, 'mewcode.jar') : dev;
}

/** 打包后优先用 jlink 出来的精简 JRE；开发态用 PATH 里的 java。 */
function javaPath(): string {
  const bundled = join(process.resourcesPath, 'runtime', 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  return app.isPackaged && existsSync(bundled) ? bundled : (process.env.MEWCODE_JAVA || 'java');
}

function hasProjectConfig(dir: string): boolean {
  return hasProviderConfig(dir);
}

/**
 * 打包版首次启动：用户主目录下也没有 ~/.mewcode/config.yaml 时，先弹设置窗。
 * 保存后写用户级配置，工作目录独立于程序安装目录，升级/卸载不丢。
 */
async function runSetup(): Promise<boolean> {
  const home = runtimeHome.dir;
  const fallbackWs = runtimeHome.redirected ? join(home, 'workspace') : defaultWorkspace(home);
  const existing = readProviderConfig(home);
  const defaults: Partial<SetupValues> & { apiKeyMasked?: string; buildStamp?: string } = {
    protocol: existing?.protocol ?? DEFAULT_PROTOCOL,
    baseUrl: existing?.baseUrl ?? DEFAULT_BASE_URL,
    model: existing?.model ?? DEFAULT_MODEL,
    workspace: config.lastProject ?? fallbackWs,
    buildStamp: BUILD_STAMP,
    ...(existing?.apiKey ? { apiKeyMasked: maskKey(existing.apiKey) } : {}),
  };
  const saved = await showSetupWindow({
    preloadPath: join(__dirname, 'setup-preload.js'),
    defaults,
    onSave: async (values) => {
      const err = validateSetup(values);
      if (err) return { error: err };
      try {
        const path = writeUserConfig(home, values);
        mkdirSync(values.workspace, { recursive: true });
        saveConfig({ ...config, lastProject: values.workspace });
        logLine('main', `setup written ${path} workspace=${values.workspace}`);
        return { ok: true };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        logLine('main', `setup write failed: ${msg}`);
        return { error: `写配置失败：${msg}` };
      }
    },
  });
  return saved !== null;
}

function hasAnyProviderConfig(): boolean {
  const home = runtimeHome.dir;
  const dirs = [process.env.MEWCODE_PROJECT, config.lastProject, home, join(app.getAppPath(), '..')].filter(
    (d): d is string => Boolean(d),
  );
  return dirs.some(hasProjectConfig);
}

/**
 * 后端 cwd：打包版固定用工作区（用户主目录或上次项目），不再要求项目本身带 config.yaml；
 * 开发态仍用仓库根目录。用户配置在 ~/.mewcode/config.yaml，后端自己会读。
 */
async function resolveProjectDir(): Promise<string> {
  const home = runtimeHome.dir;
  const override = process.env.MEWCODE_PROJECT;
  if (override && hasProjectConfig(override)) {
    saveConfig({ ...config, lastProject: override });
    return override;
  }
  if (!app.isPackaged) {
    const repo = join(app.getAppPath(), '..');
    if (hasProjectConfig(repo)) return repo;
  }
  // 配置在用户目录，cwd 用独立工作区；上次项目是真实项目时沿用，避免把文件写进主目录。
  const last = config.lastProject;
  const ws = last && last !== home ? last : (runtimeHome.redirected ? join(home, 'workspace') : defaultWorkspace(home));
  mkdirSync(ws, { recursive: true });
  return ws;
}

async function startBackend(): Promise<void> {
  if (backend.starting) return;
  backend.starting = true;
  let stderrTail = '';
  try {
    const port = await pickPort();
    const token = newToken();
    // 后端临时目录固定在 userData 下（已通过写探测）：安全软件常拦对用户目录/%TEMP% 的写入，
    // pty4j/JNA 解压原生库失败时终端会直接不可用。
    const backendTemp = join(app.getPath('userData'), 'tmp');
    try {
      mkdirSync(backendTemp, { recursive: true });
    } catch {
      /* 建不出来就让 JVM 用自己的默认临时目录 */
    }
    const plan = buildSpawnPlan({ jarPath: jarPath(), port, token, userHome: runtimeHome.dir, tempDir: backendTemp });
    // 开发态默认用仓库根目录（里面有 .mewcode/config.yaml）；打包后优先上次项目，其次用户主目录。
    // 打包后主目录通常没有 .mewcode/config.yaml，后端会直接拒绝启动（Configuration error），
    // 所以这里做一次"有没有配置"的判定，没有就弹目录选择框（只在校验通过后记住）。
    const cwd = await resolveProjectDir();
    logLine('backend', `spawn port=${port} jar=${jarPath()} cwd=${cwd}`);

    const child = spawn(javaPath(), plan.args, {
      cwd,
      env: plan.env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let spawnError: Error | null = null;
    child.once('error', (e) => {
      spawnError = e;
      logLine('backend', `spawn error: ${e.message}`);
    });
    backend.child = child;
    backend.port = port;
    backend.token = token;
    backend.url = backendUrl(port);
    child.stdout?.on('data', (b: Buffer) => logLine('backend', b.toString('utf8').trimEnd()));
    child.stderr?.on('data', (b: Buffer) => {
      const text = b.toString('utf8');
      stderrTail = (stderrTail + text).slice(-2000);
      logLine('backend', text.trimEnd());
    });

    await waitHealthy(backend.url, {
      // 后端已把 MCP 连接放到后台线程，端口约 1.5s 绑定；这里留 45s 兜底
      // （首次运行、杀软扫描、会话库迁移都可能额外耗时）。
      timeoutMs: 45_000,
      isAlive: () => child.exitCode === null && !spawnError,
    });

    child.on('exit', (code, signal) => {
      logLine('backend', `exit code=${code} signal=${signal}`);
      // 主动重启/切换项目/改 Key 时子进程也会退出，别误报"后端崩溃"。
      if (!quitting && !expectingExit) void offerRestart(code);
    });

    const url = `${backend.url}/?token=${token}`;
    const existing = liveWindow();
    if (existing) {
      await existing.loadURL(url);
      mainWindowReady = true;
      return;
    }
    const win = createWindow(url, config.window, {
      preloadPath: join(__dirname, 'preload.js'),
      onStateChange: (state) => saveConfig({ ...config, window: state }),
      onExternal: (target) => void shell.openExternal(target),
    });
    mainWindow = win;
    mainWindowReady = true;
    win.on('closed', () => {
      if (mainWindow === win) mainWindow = null;
      logLine('main', 'window closed');
    });
    logLine('main', `window created url=${url}`);
    win.once('show', () => logLine('main', 'window shown'));
    win.webContents.on('did-finish-load', () => logLine('main', 'page loaded'));
    win.webContents.on('did-fail-load', (_e, code, desc) => logLine('main', `page failed ${code} ${desc}`));
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const message = stderrTail ? `${raw}\n\n后端 stderr：\n${stderrTail}` : raw;
    logLine('main', `backend failed: ${message}`);
    const win = liveWindow();
    if (win) {
      await dialog.showMessageBox(win, {
        type: 'error',
        title: '后端启动失败',
        message,
        detail: `日志：${userData('logs', 'backend.log')}`,
        buttons: ['重试', '打开日志', '退出'],
        defaultId: 0,
        cancelId: 2,
      }).then((r) => {
        if (r.response === 0) void startBackend();
        else if (r.response === 1) openLogsFolder();
        else app.quit();
      });
    } else {
      // 这里没有可弹窗的主窗口（首启设置刚结束、或用户已关窗）。不能只弹个错误框就留在后台：
      // 那样进程会占着单实例锁且没有退出路径，下次双击直接被"已经有一个实例"挡掉。
      // 先停掉启动失败的后端（避免 java 孤儿），再提示一次并退出。
      const failed = backend.child;
      backend.child = null;
      expectingExit = true;
      try {
        await stopBackend(failed ?? {});
      } catch {
        /* 停不掉也继续退出，uncaught 路径还有 taskkill 兜底 */
      } finally {
        expectingExit = false;
      }
      dialog.showErrorBox('后端启动失败', message);
      quitting = true;
      app.exit(1);
    }
  } finally {
    backend.starting = false;
  }
}

async function offerRestart(code: number | null): Promise<void> {
  const win = liveWindow();
  if (!win || quitting) return;
  const r = await dialog.showMessageBox(win, {
    type: 'warning',
    title: '后端已停止',
    message: `后端进程退出（code=${code ?? '?'}）`,
    detail: '可以重启后端继续，日志在 ' + userData('logs', 'backend.log'),
    buttons: ['重启后端', '打开日志', '退出'],
    defaultId: 0,
    cancelId: 2,
  });
  if (r.response === 0) void startBackend();
  else if (r.response === 1) openLogsFolder();
  else app.quit();
}

/** 切换项目目录：更新最近项目并重启后端（cwd 变了，会话/工作区都要重来）。 */
export async function switchProject(dir: string): Promise<void> {
  saveConfig({
    ...config,
    lastProject: dir,
    recentProjects: normalizeRecent(config.recentProjects, dir),
  });
  await restartBackend();
}

/** 导出会话：主进程弹保存框并直接写盘，绕开 Chromium 下载目录的权限限制。 */
export async function saveSessionFile(
  filename: string,
  content: string,
): Promise<{ saved: boolean; path?: string; error?: string }> {
  const parent = liveWindow();
  // 默认放"文档"，不放下载目录（部分机器 Downloads 的 ACL 会拒绝普通用户写入）
  const defaultPath = join(app.getPath('documents'), filename);
  const options = {
    title: '导出会话',
    defaultPath,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  };
  const r = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options);
  if (r.canceled || !r.filePath) {
    return { saved: false };
  }
  try {
    await fsp.writeFile(r.filePath, content, 'utf8');
    logLine('main', `export saved path=${r.filePath}`);
    return { saved: true, path: r.filePath };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logLine('main', `export failed path=${r.filePath} error=${msg}`);
    return { saved: false, error: msg };
  }
}

export async function restartBackend(): Promise<void> {
  restartGate = restartGate.then(async () => {
    expectingExit = true;
    try {
      await stopBackend(backend.child ?? {});
    } finally {
      backend.child = null;
      expectingExit = false;
    }
    await startBackend();
  });
  return restartGate.catch((e: unknown) => {
    logLine('main', `restart failed: ${e instanceof Error ? e.message : String(e)}`);
  });
}

async function shutdown(): Promise<void> {
  quitting = true;
  for (const win of observeWindows) {
    if (!win.isDestroyed()) win.destroy();
  }
  observeWindows.clear();
  try {
    await stopBackend(backend.child ?? {});
  } finally {
    backend.child = null;
    app.quit();
  }
}

app.whenReady().then(async () => {
  logLine('main', 'ready');
  try {
    config = loadConfig();
    runtimeHome = resolveRuntimeHome();
    // 外观跟随配置；前端用 prefers-color-scheme（Mantine auto），由 nativeTheme 驱动。
    nativeTheme.themeSource = config.themeSource;
    logLine('main', `home dir=${runtimeHome.dir} redirected=${runtimeHome.redirected} theme=${config.themeSource}`);
    registerIpc({
      selectProject: async () => {
        const parent = liveWindow();
        const options = { title: '选择项目目录', properties: ['openDirectory', 'createDirectory'] as const };
        const r = parent
          ? await dialog.showOpenDialog(parent, { ...options, properties: [...options.properties] })
          : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
        if (!r.canceled && r.filePaths[0]) await switchProject(r.filePaths[0]);
      },
      switchProject,
      recentProjects: () => config.recentProjects,
      openLogs: () => openLogsFolder(),
      getUrl: () => backend.url,
      openObserve: openObserveWindow,
      saveFile: saveSessionFile,
    });
    MenuSet();
    // 首启（开发态仓库里有配置，不会触发）：先让用户填 Key，再起后端。
    if (!hasAnyProviderConfig()) {
      logLine('main', 'setup required');
      const ok = await runSetup();
      logLine('main', `setup result=${ok ? 'saved' : 'cancelled'}`);
      if (!ok) {
        quitting = true;
        app.quit();
        return;
      }
    }
    logLine('main', 'starting backend');
    await startBackend();

    if (!tray) {
      tray = createTray(
        {
          show: showMainWindow,
          reload: () => liveWindow()?.webContents.reload(),
          viewLogs: showLogsInApp,
          quit: () => void shutdown(),
        },
        (m) => logLine('main', m),
      );
    }
    // Windows 11 偶尔会把新建托盘图标吞掉；2 秒后若 bounds 仍为 0 就重建一次。
    setTimeout(() => {
      if (!tray) return;
      const b = tray.getBounds();
      logLine('main', `tray bounds x=${b.x} y=${b.y} w=${b.width} h=${b.height} aumid=com.mewcode.desktop`);
      if (b.width === 0) {
        tray.destroy();
        tray = createTray(
          {
            show: showMainWindow,
            reload: () => liveWindow()?.webContents.reload(),
            viewLogs: showLogsInApp,
            quit: () => void shutdown(),
          },
          (m) => logLine('main', `recreate: ${m}`),
        );
        const b2 = tray.getBounds();
        logLine('main', `tray recreated bounds w=${b2.width} h=${b2.height}`);
      }
    }, 2000);

    app.on('activate', () => {
      showMainWindow();
    });
  } catch (e) {
    const msg = e instanceof Error ? (e.stack ?? e.message) : String(e);
    logLine('main', `startup failed: ${msg}`);
    dialog.showErrorBox('mewcode 启动失败', `${msg}\n\n日志：${userData('logs', 'main.log')}`);
    app.exit(1);
  }
});

function MenuSet(): void {
  const menu = buildMenu({
    onSelectProject: async () => {
      const parent = liveWindow();
      const options = { title: '选择项目目录', properties: ['openDirectory'] as const };
      const r = parent
        ? await dialog.showOpenDialog(parent, { ...options, properties: [...options.properties] })
        : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
      if (!r.canceled && r.filePaths[0]) await switchProject(r.filePaths[0]);
    },
    onSetupApiKey: () => {
      void runSetup().then((ok) => {
        if (ok) void restartBackend();
      });
    },
    onRestartBackend: () => void restartBackend(),
    onOpenLogs: () => openLogsFolder(),
    onViewLogs: () => showLogsInApp(),
    onTestTray: () => {
      logLine('main', `tray test requested tray=${tray ? 'yes' : 'no'}`);
      tray?.displayBalloon({ title: 'mewcode', content: '托盘测试：看到这个气泡说明托盘已注册' });
    },
    onQuit: () => void shutdown(),
    themeSource: config.themeSource,
    onSetTheme: (themeSource) => {
      config = { ...config, themeSource };
      saveConfig(config);
      nativeTheme.themeSource = themeSource;
      MenuSet();
      logLine('main', `theme=${themeSource}`);
    },
  });
  Menu.setApplicationMenu(menu);
}

app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  void shutdown();
});

app.on('window-all-closed', () => {
  // 关闭主窗口即退出；但首启设置窗关闭时主窗口还没建，不能在这里退出（否则填完 Key 就"没有弹窗"了）。
  if (!quitting && mainWindowReady) void shutdown();
});










