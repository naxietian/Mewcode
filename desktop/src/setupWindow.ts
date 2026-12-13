/**
 * 首次启动 / 设置 API Key 的独立窗口。
 * 页面是内联 HTML（data: URL），只通过 preload 暴露的 mewcodeSetup 回传，不碰后端。
 */
import { BrowserWindow, dialog, ipcMain, nativeTheme, screen } from 'electron';
import type { SetupValues } from './setup';

/** 生成设置窗的内联 HTML。导出是为了能在单测里断言掩码/预填行为（不依赖 Electron）。 */
export function setupWindowHtml(defaults: Partial<SetupValues> & { apiKeyMasked?: string }): string {
  const d = JSON.stringify(defaults).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>mewcode 设置</title>
<style>
  :root { color-scheme: light dark; --bg:#ffffff; --fg:#1f2328; --muted:#6b7280; --label:#374151;
          --input-bg:#ffffff; --border:#d0d7de; --btn-bg:#f3f4f6; --err:#dc2626; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#14161a; --fg:#e6e8eb; --muted:#9aa0a6; --label:#c8ccd0;
            --input-bg:#1b1e23; --border:#33383f; --btn-bg:#23262b; --err:#f87171; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 22px 24px; background: var(--bg); color: var(--fg);
         font: 13px/1.6 "Microsoft YaHei UI", "Segoe UI", sans-serif; }
  h1 { font-size: 16px; margin: 0 0 4px; font-weight: 600; }
  p.sub { margin: 0 0 16px; color: var(--muted); font-size: 12px; }
  label { display: block; margin: 10px 0 4px; color: var(--label); font-size: 12px; }
  input, select { width: 100%; padding: 7px 9px; border: 1px solid var(--border); border-radius: 6px;
          background: var(--input-bg); color: var(--fg); font: inherit; outline: none; }
  input:focus, select:focus { border-color: #3b82f6; }
  .row { display: flex; gap: 8px; }
  .row > * { flex: 1; }
  .hint { color: var(--muted); font-size: 11px; margin-top: 3px; }
  .err { color: var(--err); font-size: 12px; min-height: 18px; margin-top: 10px; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
  button { padding: 7px 16px; border-radius: 6px; border: 1px solid var(--border);
           background: var(--btn-bg); color: var(--fg); font: inherit; cursor: pointer; }
  button.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
  button:disabled { opacity: .5; cursor: default; }
</style></head><body>
<h1>配置模型服务</h1>
<p class="sub">填一次即可，保存在 ~/.mewcode/config.yaml。之后可从菜单「文件 → 设置 API Key…」修改。</p>
<label>API Key</label>
<p class="hint" id="keyHint"></p>
<input id="apiKey" type="text" placeholder="粘贴 API Key" autofocus>
<label>Base URL</label>
<input id="baseUrl">
<label>模型名</label>
<input id="model">
<div class="row">
  <div><label>协议</label>
    <select id="protocol">
      <option value="openai-compat">openai-compat（DeepSeek/Kimi/GLM 等）</option>
      <option value="openai">openai</option>
      <option value="anthropic">anthropic</option>
    </select></div>
</div>
<label>工作目录</label>
<div class="row"><input id="workspace" style="flex:1 1 auto"><button id="pick" style="flex:0 0 auto">浏览…</button></div>
<div class="hint">后端以这个目录为工作区；文件和会话都记在这里。可以输入任意路径，也可以点「浏览…」选。</div>
<div class="hint" id="build"></div>
<div class="err" id="err"></div>
<div class="actions">
  <button id="cancel">退出</button>
  <button id="save" class="primary">保存并启动</button>
</div>
<script>
  const d = ${d};
  const $ = (id) => document.getElementById(id);
  const masked = d.apiKeyMasked || '';
  const keyEl = $('apiKey');
  if (masked) {
    keyEl.value = masked;
    keyEl.addEventListener('focus', () => { if (keyEl.value === masked) keyEl.select(); });
    $('keyHint').textContent = '当前已保存（中间打码）。不修改就保持原样，直接粘贴新 Key 会覆盖。';
  }
  $('baseUrl').value = d.baseUrl || 'https://api.deepseek.com/v1';
  $('model').value = d.model || 'deepseek-v4.1-flash-1017';
  $('protocol').value = d.protocol || 'openai-compat';
  $('workspace').value = d.workspace || '';
  if (d.buildStamp) $('build').textContent = '构建：' + d.buildStamp;
  $('cancel').onclick = () => window.mewcodeSetup.cancel();
  $('pick').onclick = async () => {
    const picked = await window.mewcodeSetup.pickDir($('workspace').value);
    if (picked) $('workspace').value = picked;
  };
  $('save').onclick = async () => {
    const err = $('err');
    const keyNow = $('apiKey').value.trim();
    const keepKey = !!masked && (!keyNow || keyNow === masked);
    const v = {
      apiKey: $('apiKey').value,
      keepKey,
      baseUrl: $('baseUrl').value,
      model: $('model').value,
      protocol: $('protocol').value,
      workspace: $('workspace').value,
    };
    if (!keepKey && !v.apiKey.trim()) { err.textContent = '请填写 API Key'; return; }
    err.textContent = '';
    $('save').disabled = true;
    const r = await window.mewcodeSetup.save(v);
    if (r && r.error) { err.textContent = r.error; $('save').disabled = false; }
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.mewcodeSetup.cancel(); });
</script>
</body></html>`;
}

export interface SetupWindowOptions {
  preloadPath: string;
  defaults: Partial<SetupValues> & { apiKeyMasked?: string };
  /** 保存动作放在窗口内执行：失败时窗口不关、把错误显示在表单上，而不是悄悄退出。 */
  onSave: (values: SetupValues) => Promise<{ ok: true } | { error: string }>;
}

/** 同一时刻只允许一个设置窗：重复调用聚焦已有窗口并复用同一个 Promise（避免 IPC channel 撞车）。 */
let active: { win: BrowserWindow; promise: Promise<SetupValues | null> } | null = null;

/** 打开设置窗并等待结果；取消/关闭返回 null。 */
export function showSetupWindow(opts: SetupWindowOptions): Promise<SetupValues | null> {
  if (active) {
    const { win } = active;
    if (!win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    return active.promise;
  }
  let winRef: BrowserWindow | null = null;
  const promise = open(opts, (w) => {
    winRef = w;
  }).finally(() => {
    active = null;
  });
  active = { win: winRef!, promise };
  return promise;
}

function open(opts: SetupWindowOptions, onWin: (win: BrowserWindow) => void): Promise<SetupValues | null> {
  return new Promise((resolve) => {
    const area = screen.getPrimaryDisplay().workAreaSize;
    const win = new BrowserWindow({
      width: 540,
      height: 560,
      x: Math.round((area.width - 540) / 2),
      y: Math.round((area.height - 560) / 2),
      resizable: false,
      minimizable: false,
      maximizable: false,
      title: 'mewcode 设置',
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#14161a' : '#ffffff',
      autoHideMenuBar: true,
      // 首启唯一 UI：不能依赖 ready-to-show（禁用 GPU 的机器上偶尔不触发），直接显示。
      show: true,
      webPreferences: {
        preload: opts.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    let settled = false;
    let result: SetupValues | null = null;
    const cleanup = (): void => {
      ipcMain.removeHandler('setup:save');
      ipcMain.removeHandler('setup:pick-dir');
      ipcMain.removeListener('setup:cancel', onCancel);
    };
    const done = (value: SetupValues | null): void => {
      if (settled) return;
      settled = true;
      result = value;
      cleanup();
      if (!win.isDestroyed()) win.close();
    };
    const onCancel = (): void => done(null);
    ipcMain.handle('setup:save', async (_e, values: SetupValues) => {
      try {
        const r = await opts.onSave(values);
        if ('error' in r) return { error: r.error };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
      done(values);
      return { ok: true };
    });
    ipcMain.on('setup:cancel', onCancel);
    ipcMain.handle('setup:pick-dir', async (_e, current: string) => {
      const r = await dialog.showOpenDialog(win, {
        title: '选择工作目录',
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: current || undefined,
      });
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
    });
    // 等窗口真正 closed 再返回：主流程随后调用 liveWindow() 时，不能拿到这个正在关闭的设置窗。
    win.on('closed', () => {
      cleanup();
      resolve(settled ? result : null);
    });
    // ready-to-show 只做兜底，不作为显示的前提
    win.once('ready-to-show', () => {
      if (!win.isVisible() && !win.isDestroyed()) win.show();
    });
void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(setupWindowHtml(opts.defaults)));
  });
}


