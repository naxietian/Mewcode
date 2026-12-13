import { render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeBytes } from '../lib/base64';

const h = vi.hoisted(() => ({ writes: [] as Uint8Array[] }));

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    loadAddon = vi.fn();
    open = vi.fn();
    dispose = vi.fn();
    write = (data: string | Uint8Array) => h.writes.push(data as Uint8Array);
    onData = vi.fn(() => ({ dispose: vi.fn() }));
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit = vi.fn(); } }));

class FakeSocket {
  static instances: FakeSocket[] = [];
  static OPEN = 1;
  readyState = 1;
  url: string;
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text) as Record<string, unknown>);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  emit(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  open() {
    this.onopen?.();
  }
}

beforeEach(() => {
  FakeSocket.instances = [];
  h.writes = [];
  vi.stubGlobal('WebSocket', Object.assign(FakeSocket, { OPEN: 1 }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function mount() {
  const { TerminalPanel } = await import('./TerminalPanel');
  const view = render(
    <MantineProvider>
      <TerminalPanel sessionId="s1" token="tok" />
    </MantineProvider>,
  );
  const socket = FakeSocket.instances[0]!;
  socket.open();
  return { view, socket };
}

describe('TerminalPanel（/terminal 帧）', () => {
  it('打开连接后发 terminal_open，带会话与尺寸', async () => {
    const { socket } = await mount();
    expect(socket.url).toContain('/terminal?token=tok');
    expect(socket.sent[0]).toMatchObject({ type: 'terminal_open', sessionId: 's1', cols: 80, rows: 24 });
  });

  it('terminal_ready 写缓冲快照，terminal_output 写增量字节', async () => {
    const { socket } = await mount();
    socket.emit({ type: 'terminal_ready', sessionId: 's1', shell: 'pwsh.exe', cols: 80, rows: 24, buffered: encodeBytes(new TextEncoder().encode('旧输出')) });
    socket.emit({ type: 'terminal_output', data: encodeBytes(new TextEncoder().encode('新输出')) });
    const text = h.writes.map((bytes) => new TextDecoder().decode(bytes)).join('');
    expect(text).toBe('旧输出新输出');
  });

  it('terminal_error 显示可读原因但不崩溃', async () => {
    const { socket } = await mount();
    socket.emit({ type: 'terminal_error', message: '终端不可用：ConPTY 不可用' });
    await waitFor(() => expect(screen.getByText(/终端不可用：ConPTY 不可用/)).toBeTruthy());
  });

  it('收起/卸载时发 terminal_close 只解除跟随', async () => {
    const { view, socket } = await mount();
    view.unmount();
    expect(socket.sent.some((frame) => frame.type === 'terminal_close')).toBe(true);
    expect(socket.closed).toBe(true);
  });
});
