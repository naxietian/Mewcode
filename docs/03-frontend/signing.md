# Windows 安装包签名（m4-A）

> 目标：有证书的机器/CI 一条命令签出可用安装包；没证书的开发机构建照常、明确提示"未签名"。
> 实现：`desktop/scripts/signing.js`（决策纯函数）+ `afterPack.js`（签名 exe）+ `afterAllArtifactBuild.js`（签名 setup.exe）。

## 凭据

| 环境变量 | 含义 | 缺省行为 |
|---|---|---|
| `WIN_CSC_LINK` | 本地 PFX 路径或 `file:///C:/keys/a.pfx` | 不签名，写 `signing-skipped.txt` |
| `CSC_KEY_PASSWORD` | PFX 密码 | 不签名（**不猜密码**），写 `signing-skipped.txt` |

- 只支持**本地 PFX**；`base64:` 或 `https://` 形式请先落盘（本实现不下载/不解码）。
- 有证书但不签名会导致 SmartScreen 警告；签名后首次运行仍可能提示"未知发布者"，直到积累声誉。

## 构建

```powershell
$env:WIN_CSC_LINK = 'C:\keys\mewcode.pfx'
$env:CSC_KEY_PASSWORD = '***'
cd desktop
npm run dist        # release/ 下 setup.exe 与 win-unpacked/mewcode.exe 都会被签
```

无凭据：

```powershell
cd desktop
npm run dist        # 正常出包；release/signing-skipped.txt 写明原因
```

## 验证

```powershell
pwsh -NoProfile -File desktop\scripts\verify-signature.ps1 -Path desktop\release\mewcode-<版本>-setup.exe
# 退出码：0=Valid；2=NotSigned；1=无效/文件不存在
```

`accept-m4.ps1` 的第 6 步在 `-Signature valid` 路径调用它（`-Signature skipped` 路径只断言"构建成功 + `signing-skipped.txt` 存在"，不把未签名当失败）；`-Signature valid` 需要 `$env:WIN_CSC_LINK` 指向本地 PFX 且设置 `$env:CSC_KEY_PASSWORD`（本仓库不提供证书）。

## 限制

- signtool 需 Windows SDK 在 `PATH`（干净 CI 需先装）；
- 时间戳用 DigiCert（`http://timestamp.digicert.com`）；
- 本仓库不保存证书；CI 用 secrets 注入环境变量。

## 本机环境注意（ACL 受限的开发机）

这台机器 `%LOCALAPPDATA%` 与 `%TEMP%` 对打包进程不可写（ACL 拒绝），直接 `npm run dist`
会在 Electron 下载/NSIS 临时文件处失败。用工作区缓存与临时目录规避：

```powershell
$env:ELECTRON_CACHE = 'D:\develop\mewcode-java\desktop\.cache\electron'
$env:ELECTRON_BUILDER_CACHE = 'D:\develop\mewcode-java\desktop\.cache\electron-builder'
$env:TEMP = 'D:\develop\mewcode-java\desktop\.cache\tmp'; $env:TMP = $env:TEMP
cd desktop; npm run dist
```

`accept-m4.ps1` 已内置这几行。

## 离线打包（2026-12-13 追加）

受限网络下 `app-builder` 会重新下载 Electron zip（本机曾卡住 20+ 分钟）。`electron-builder.yml`
已设 `electronDist: node_modules/electron/dist`，直接复用 `desktop/node_modules/electron` 里
已安装的 Electron 38.8.6 二进制（含 `version`），无需联网。

注意：NSIS 的 `!tempfile` 走 `GetTempPath`，**只设 `TEMP` 不设 `TMP` 会在打包阶段报
`Unable to create temporary file`**——两个变量都要指向同一可写目录。
