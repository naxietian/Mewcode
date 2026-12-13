/**
 * electron-builder afterPack：用缓存里的 rcedit 手工补 exe 图标与版本信息，然后签名。
 *
 * 背景：这台机器上 electron-builder 自带 signAndEditExecutable 会解压 winCodeSign
 * （含符号链接），7z 解压失败；关掉后 exe 就是 Electron 默认图标。这里绕开那一步，
 * 直接调用 .cache/builder/winCodeSign/<hash>/rcedit-x64.exe（已解压好的单文件）。
 * 换机器/CI 时若缓存不存在则跳过并打印提示，不阻断打包。
 *
 * 签名：先 rcedit 再签（签名覆盖图标/版本），凭据规则见 scripts/signing.js 与
 * docs/03-frontend/signing.md。无凭据时只打印原因，不中断构建。
 */
const { execFileSync } = require('node:child_process');
const { existsSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { resolveSigningPlan, signCommand } = require('./signing.js');

function findRcedit() {
  const cache = join(__dirname, '..', '.cache', 'builder', 'winCodeSign');
  if (!existsSync(cache)) return null;
  for (const dir of readdirSync(cache)) {
    for (const name of ['rcedit-x64.exe', 'rcedit.exe']) {
      const p = join(cache, dir, name);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function editExeResources(context, exe, icon) {
  const rcedit = findRcedit();
  if (!rcedit || !existsSync(icon)) {
    console.log('[afterPack] 没有缓存 rcedit 或图标，跳过 exe 图标/版本补写');
    return;
  }
  const version = context.packager.appInfo.version;
  execFileSync(
    rcedit,
    [
      exe,
      '--set-icon', icon,
      '--set-file-version', version,
      '--set-product-version', version,
      '--set-version-string', 'ProductName', 'mewcode',
      '--set-version-string', 'FileDescription', 'mewcode',
      '--set-version-string', 'CompanyName', 'mewcode',
    ],
    { stdio: 'inherit' },
  );
  console.log('[afterPack] exe 图标/版本已写入');
}

function signExe(plan, exe) {
  const argv = signCommand(plan, exe);
  if (argv.length === 0) return;
  try {
    execFileSync(argv[0], argv.slice(1), { stdio: 'inherit' });
  } catch (error) {
    const detail = String((error && error.stderr) || error).slice(0, 500);
    throw new Error(`[afterPack] signtool 失败（${exe}）：${detail}`);
  }
  console.log('[afterPack] exe 已签名');
}

exports.default = async function afterPack(context) {
  if (process.platform !== 'win32') return;
  const exe = join(context.appOutDir, 'mewcode.exe');
  if (!existsSync(exe)) {
    console.log(`[afterPack] ${exe} 不存在，跳过`);
    return;
  }
  editExeResources(context, exe, join(__dirname, '..', 'assets', 'icon.ico'));

  const plan = resolveSigningPlan(process.env);
  if (plan.mode === 'signtool') {
    signExe(plan, exe);
  } else {
    console.log(`[afterPack] 跳过签名：${plan.reason}`);
  }
};
