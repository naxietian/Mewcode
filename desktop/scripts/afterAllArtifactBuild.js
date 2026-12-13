/**
 * electron-builder afterAllArtifactBuild：给安装包等最终产物签名；无凭据时写
 * `signing-skipped.txt` 说明原因（让用户明确知道"没签名"而不是以为坏了）。
 *
 * <p>为什么和 afterPack 分开：afterPack 只能看到 win-unpacked，NSIS 安装包在
 * 它之后才生成（NSIS 会重新压缩，签名必须落在最终 setup.exe 上）。
 */
const { execFileSync } = require('node:child_process');
const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { resolveSigningPlan, signCommand, skippedNotice } = require('./signing.js');

function signArtifact(plan, file) {
  const argv = signCommand(plan, file);
  if (argv.length === 0) return;
  try {
    execFileSync(argv[0], argv.slice(1), { stdio: 'inherit' });
    console.log(`[signing] 已签名：${file}`);
  } catch (error) {
    const detail = String((error && error.stderr) || error).slice(0, 500);
    throw new Error(`[signing] signtool 失败（${file}）：${detail}`);
  }
}

exports.default = async function afterAllArtifactBuild(context) {
  const plan = resolveSigningPlan(process.env);
  const outDir = context.outDir || join(__dirname, '..', 'release');
  const artifacts = Array.isArray(context.artifactPaths) ? context.artifactPaths : [];

  if (plan.mode === 'skip') {
    writeFileSync(join(outDir, 'signing-skipped.txt'), skippedNotice(plan), 'utf8');
    console.log(`[signing] 跳过：${plan.reason}（已写 signing-skipped.txt）`);
    return;
  }

  let signed = 0;
  for (const artifact of artifacts) {
    if (/\.(exe|msi|msix)$/i.test(artifact) && existsSync(artifact)) {
      signArtifact(plan, artifact);
      signed += 1;
    }
  }
  if (signed === 0) console.log('[signing] 无 exe/msi 产物可签名');
};
