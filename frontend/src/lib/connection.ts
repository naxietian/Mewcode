/**
 * 连接层：SSE 下行 + WS 上行，断线指数退避重连，seq 缺口触发重放。
 * 所有依赖可注入（connectSse/openWs/sleep），方便在 jsdom 里测时序。
 */
import type { Envelope } from '../types/protocol';
import { SeqTracker } from './seq';
import { connectSse as defaultConnectSse, type SseMessage } from './sse';

export type ConnStatus = 'connecting' | 'open' | 'closed';

export interface WsLike {
  send: (data: string) => void;
  close: () => void;
}

export interface ConnectionOptions {
  baseUrl?: string;
  token: string;
  onEvent: (env: Envelope) => void;
  onStatus?: (s: ConnStatus) => void;
  onResync?: (lastEventId: number | null) => void;
  connectSse?: typeof defaultConnectSse;
  openWs?: (url: string) => WsLike;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const BASE_DELAY = 1000;
const MAX_DELAY = 30000;

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });
}

export class Connection {
  private readonly opts: ConnectionOptions & {
    baseUrl: string;
    connectSse: typeof defaultConnectSse;
    openWs: (url: string) => WsLike;
    sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  };
  private readonly seq = new SeqTracker();
  private stopCtrl: AbortController | null = null;
  private ws: WsLike | null = null;
  private stopped = true;
  private gap = false;

  constructor(options: ConnectionOptions) {
    const { baseUrl = '', connectSse, openWs, sleep, ...rest } = options;
    this.opts = {
      ...rest,
      baseUrl,
      connectSse: connectSse ?? defaultConnectSse,
      openWs: openWs ?? ((url) => new WebSocket(url) as unknown as WsLike),
      sleep: sleep ?? defaultSleep,
    };
  }

  get lastEventId(): number | null {
    return this.seq.lastEventId;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.stopCtrl = new AbortController();
    this.openWs();
    void this.sseLoop(this.stopCtrl.signal);
  }

  stop(): void {
    this.stopped = true;
    this.stopCtrl?.abort();
    this.ws?.close();
    this.ws = null;
    this.opts.onStatus?.('closed');
  }

  /** 上行：只走 WS，永不回显事件。 */
  sendUp(payload: Record<string, unknown>): boolean {
    if (!this.ws) return false;
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  private openWs(): void {
    const wsUrl = `${this.opts.baseUrl.replace(/^http/, 'ws')}/ws`;
    this.ws = this.opts.openWs(wsUrl);
  }

  private handleMessage(msg: SseMessage): void {
    let env: Envelope;
    try {
      env = JSON.parse(msg.data) as Envelope;
    } catch {
      return; // 协议外帧直接忽略，不猜
    }
    const result = this.seq.accept(env.seq);
    if (result === 'duplicate') return;
    if (result === 'gap') {
      this.gap = true;
      this.stopCtrl?.abort(); // 断开重连，由服务端从 lastEventId+1 补发
      return;
    }
    this.opts.onEvent(env);
  }

  private async sseLoop(signal: AbortSignal): Promise<void> {
    let delay = BASE_DELAY;
    while (!this.stopped) {
      this.opts.onStatus?.('connecting');
      const lastId = this.seq.lastEventId;
      try {
        await this.opts.connectSse({
          url: `${this.opts.baseUrl}/events`,
          token: this.opts.token,
          lastEventId: lastId != null ? String(lastId) : undefined,
          signal,
          onMessage: (m) => this.handleMessage(m),
        });
      } catch {
        // 非 2xx/网络错误：走退避
      }
      if (this.stopped) break;

      if (this.gap) {
        this.gap = false;
        delay = BASE_DELAY;
        this.seq.reset();
        this.opts.onResync?.(this.seq.lastEventId);
        continue;
      }

      this.opts.onStatus?.('closed');
      await this.opts.sleep(delay, signal);
      delay = Math.min(delay * 2, MAX_DELAY);
    }
  }
}