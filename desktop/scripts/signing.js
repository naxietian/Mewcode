/**
 * Windows 安装包签名：环境变量 → 签名计划 → signtool 参数。
 *
 * <p>约定（见 docs/03-frontend/signing.md）：
 * <ul>
 *   <li>`WIN_CSC_LINK`：本地 PFX 路径或 `file://` URI；</li>
 *   <li>`CSC_KEY_PASSWORD`：PFX 密码，缺一不签（不猜密码）；</li>
 *   <li>base64/HTTPS 形式请先落盘成本地文件，本实现不负责下载/解码；</li>
 *   <li>无凭据不是错误：构建照常，只写 `signing-skipped.txt`。</li>
 * </ul>
 *
 * <p>本文件被 electron-builder 用 `require()` 加载，必须是 CommonJS。
 */

const SIGNTOOL = 'signtool';
const TIMESTAMP_URL = 'http://timestamp.digicert.com';

/**
 * 纯函数：只读环境变量，不碰文件系统。
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{ mode: 'skip' | 'signtool', reason: string, certPath?: string, password?: string }}
 */
function resolveSigningPlan(env) {
  const raw = (env && env.WIN_CSC_LINK ? String(env.WIN_CSC_LINK) : '').trim();
  const password = env && env.CSC_KEY_PASSWORD ? String(env.CSC_KEY_PASSWORD) : '';

  if (!raw) {
    return { mode: 'skip', reason: '未设置 WIN_CSC_LINK（无签名凭据）' };
  }
  if (!password) {
    return { mode: 'skip', reason: '缺少 CSC_KEY_PASSWORD（不猜密码）' };
  }
  if (/^base64:/i.test(raw)) {
    return { mode: 'skip', reason: 'base64 凭据请先落盘为本地 PFX（本实现不负责解码）' };
  }
  if (/^https?:\/\//i.test(raw)) {
    return { mode: 'skip', reason: '远程凭据请先下载为本地 PFX（本实现只支持本地 PFX）' };
  }

  let certPath = raw;
  if (/^file:\/\//i.test(raw)) {
    try {
      certPath = decodeURIComponent(new URL(raw).pathname);
      // file:///C:/keys/a.pfx → /C:/keys/a.pfx（Windows 去掉前导斜杠）
      if (/^\/[A-Za-z]:\//.test(certPath)) certPath = certPath.slice(1);
    } catch {
      return { mode: 'skip', reason: `无法解析 WIN_CSC_LINK：${raw}` };
    }
  }

  return { mode: 'signtool', reason: '', certPath, password };
}

/**
 * 纯函数：单个文件的 signtool argv；skip 模式返回空数组（调用方据此跳过）。
 *
 * @param {{ mode: 'skip' | 'signtool', certPath?: string, password?: string }} plan
 * @param {string} filePath
 * @returns {string[]}
 */
function signCommand(plan, filePath) {
  if (!plan || plan.mode !== 'signtool') return [];
  return [
    SIGNTOOL,
    'sign',
    '/fd',
    'SHA256',
    '/f',
    plan.certPath,
    '/p',
    plan.password,
    '/tr',
    TIMESTAMP_URL,
    '/td',
    'SHA256',
    filePath,
  ];
}

/**
 * 写进 `signing-skipped.txt` 的一行说明（含原因，便于用户知道为什么没签名）。
 *
 * @param {{ reason: string }} plan
 * @returns {string}
 */
function skippedNotice(plan) {
  const reason = plan && plan.reason ? plan.reason : '未知原因';
  return `未签名（signing skipped）：${reason}\r\n`;
}

module.exports = { resolveSigningPlan, signCommand, skippedNotice };
