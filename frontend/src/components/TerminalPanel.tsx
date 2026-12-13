/**
 * 终端面板（spec C1–C5）：xterm 只负责显示与键盘，字节走 `/terminal`。
 *
 * <p>关键约定：
 * - 帧里一律 base64（任意字节，容忍 ANSI 转义与中文）；
 * - 面板关闭只解除跟随，服务端进程保留，切回会话重新 open 会收到缓冲快照（C3）；
 * - 终端连不上只影响这块面板，不抛到 App（C5/C6）。
 */
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { Button, Group, Paper, Text } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { decodeBytes, encodeBytes, encodeString } from '../lib/base64';
import { wsUrl } from '../lib/endpoint';
import '@xterm/xterm/css/xterm.css';

type Phase = 'connecting' | 'ready' | 'closed' | 'exited' | 'error';

export function TerminalPanel(props: { sessionId: string; token: string; onClose?: () => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>('connecting');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = holder.current;
    if (!element) return;
    const term = new Terminal({
      convertEol: true,
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'Cascadia Mono, Consolas, monospace',
      scrollback: 5000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(element);
    fit.fit();

    const socket = new WebSocket(wsUrl('/terminal', props.token));
    let disposed = false;
    const send = (frame: object) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
    };
    const resizeFrame = () => ({ type: 'terminal_resize', cols: term.cols, rows: term.rows });

    socket.onopen = () => {
      send({ type: 'terminal_open', sessionId: props.sessionId, cols: term.cols, rows: term.rows });
    };
    socket.onmessage = (event) => {
      let frame: { type?: string; data?: string; buffered?: string; message?: string; code?: number };
      try {
        frame = JSON.parse(String(event.data));
      } catch {
        return;
      }
      switch (frame.type) {
        case 'terminal_ready':
          term.write(decodeBytes(frame.buffered ?? ''));
          setPhase('ready');
          break;
        case 'terminal_output':
          term.write(decodeBytes(frame.data ?? ''));
          break;
        case 'terminal_exit':
          setPhase('exited');
          setNotice(`进程已退出（code=${frame.code ?? -1}），点"重连"重新打开`);
          break;
        case 'terminal_error':
          setPhase('error');
          setNotice(frame.message ?? '终端不可用');
          break;
        default:
          break;
      }
    };
    socket.onclose = () => {
      if (!disposed) setPhase((p) => (p === 'exited' || p === 'error' ? p : 'closed'));
    };

    const input = term.onData((text) => send({ type: 'terminal_input', data: encodeBytes(new TextEncoder().encode(text)) }));
    const observer = new ResizeObserver(() => {
      fit.fit();
      send(resizeFrame());
    });
    observer.observe(element);

    return () => {
      disposed = true;
      observer.disconnect();
      input.dispose();
      // 只解除跟随：进程保留，切回来还能看到原来的输出（C3）
      send({ type: 'terminal_close' });
      socket.close();
      term.dispose();
    };
  }, [attempt, props.sessionId, props.token]);

  return (
    <Paper withBorder style={{ height: 300, display: 'flex', flexDirection: 'column' }} data-testid="terminal-panel">
      <Group justify="space-between" px="xs" py={4} style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <Text size="xs" c="dimmed">
          终端 · {phase === 'ready' ? '已连接' : phase === 'connecting' ? '连接中…' : phase === 'closed' ? '连接断开' : phase === 'exited' ? '已退出' : '不可用'}
          {notice && phase !== 'ready' ? ` · ${notice}` : ''}
        </Text>
        <Group gap={4}>
          {(phase === 'closed' || phase === 'exited' || phase === 'error') && (
            <Button size="compact-xs" variant="subtle" data-testid="terminal-reconnect" onClick={() => setAttempt((n) => n + 1)}>
              重连
            </Button>
          )}
          {props.onClose && (
            <Button size="compact-xs" variant="subtle" data-testid="terminal-close" onClick={() => props.onClose?.()}>
              收起
            </Button>
          )}
        </Group>
      </Group>
      <div ref={holder} style={{ flex: 1, minHeight: 0, padding: 4, background: '#1b1b1f' }} data-testid="terminal-host" />
    </Paper>
  );
}

/** 键盘输入 → 帧 data 的便捷函数（测试直接复用，避免重复 TextEncoder）。 */
export function inputFrame(text: string): string {
  return JSON.stringify({ type: 'terminal_input', data: encodeString(text) });
}
