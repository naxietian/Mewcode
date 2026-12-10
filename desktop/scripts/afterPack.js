/**
 * electron-builder afterPack：用缓存里的 rcedit 手工补 exe 图标与版本信息。
 *
 * 背景：这台机器上 electron-builder 自带 signAndEditExecutable 会解压 winCodeSign
 * （含符号链接），7z 解压失败；关掉后 exe 就是 Electron 默认图标。这里绕开那一步，
 * 直接调用 .cache/builder/winCodeSign/<hash>/rcedit-x64.exe（已解压好的单文件）。
 * 换机器/CI 时若缓存不存在则跳过并打印提示，不阻断打包。
 */
const { execFileSync } = require('node:child_process');
const { existsSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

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

exports.default = async function afterPack(context) {
  if (process.platform !== 'win32') return;
  const exe = join(context.appOutDir, 'mewcode.exe');
  const icon = join(__dirname, '..', 'assets', 'icon.ico');
  const rcedit = findRcedit();
  if (!existsSync(exe)) {
    console.log(`[afterPack] ${exe} 不存在，跳过 rcedit`);
    return;
  }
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
};