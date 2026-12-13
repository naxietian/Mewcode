// 终端 WS 冒烟客户端（浏览器行为等价）：open → 回显 → 断开 → 重开看缓冲（C3）。
// 用法：node scripts/term-smoke.mjs <port> <token>
const [, , port, token] = process.argv;
const marker = 'mewcode-term-ok';
const url = `ws://127.0.0.1:${port}/terminal?token=${token}`;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeAll(text) {
  return [...text.matchAll(/"(?:data|buffered)":"([^"]*)"/g)]
    .map((m) => Buffer.from(m[1], 'base64').toString('utf8'))
    .join('');
}

// 打开一条连接并等到 terminal_ready，返回 { ws, ready, frames }
function openTerminal(timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let raw = '';
    const timer = setTimeout(() => reject(new Error('等 terminal_ready 超时')), timeoutMs);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'terminal_open', sessionId: 'node-smoke', cols: 100, rows: 30 }));
    ws.onmessage = (event) => {
      const frame = String(event.data);
      raw += frame;
      if (frame.includes('"type":"terminal_ready"')) {
        clearTimeout(timer);
        resolve({ ws, ready: frame, frames: () => raw });
      }
      if (frame.includes('"type":"terminal_error"')) {
        clearTimeout(timer);
        reject(new Error('服务端报终端不可用：' + frame));
      }
    };
    ws.onerror = () => reject(new Error('WebSocket 连接失败'));
  });
}

function send(ws, frame) {
  ws.send(JSON.stringify(frame));
}

async function waitFor(ws, needle, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    let raw = '';
    const timer = setTimeout(() => reject(new Error(`等输出超时：${raw.slice(-200)}`)), timeoutMs);
    ws.addEventListener('message', (event) => {
      raw += String(event.data);
      if (decodeAll(raw).includes(needle)) {
        clearTimeout(timer);
        resolve(raw);
      }
    });
  });
}

async function main() {
  const first = await openTerminal();
  console.log('STEP 2 终端打开');
  const echo = waitFor(first.ws, marker);
  send(first.ws, { type: 'terminal_input', data: Buffer.from(`echo ${marker}\r\n`).toString('base64') });
  await echo;
  console.log('STEP 3 输入 echo 并收到输出');

  first.ws.close();
  await delay(400);

  const second = await openTerminal();
  const buffered = decodeAll(second.ready);
  if (!buffered.includes(marker)) {
    throw new Error(`重开没拿到缓冲快照（C3 失败）：${buffered.slice(0, 200)}`);
  }
  console.log('STEP 4 关掉重开，缓冲快照仍在（C3）');
  second.ws.close();
  await delay(200);
  console.log('SMOKE PASS');
}

main().then(
  () => process.exit(0),
  (error) => {
    console.log('SMOKE FAIL：' + error.message);
    process.exit(1);
  },
);
