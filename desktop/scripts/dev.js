// 开发启动器：先清掉会让 Electron 退化成纯 Node 的环境变量，再拉起真实的应用进程。
// 背景：从某些宿主（例如 Electron 应用派生的 shell）启动时，ELECTRON_RUN_AS_NODE=1 会被继承，
// 此时 `electron .` 以 Node 模式执行 main.js，`app` 为 undefined，进程会立刻退出且没有窗口。
const { spawn } = require('node:child_process');
const electronPath = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;

const child = spawn(electronPath, ['.', '--no-sandbox'], { stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 0));