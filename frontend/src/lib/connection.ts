/**
 * 连接层：SSE 下行 + WS 上行，断线指数退避重连，seq 缺口触发重放。
 * 所有依赖可注入（connectSse/openWs/sleep），方便在 jsdom 里测时序。
 */
import type { Envelope } from '../types/protocol';
import { SeqTracker } from './seq';
import { SseHttpError, connectSse as defaultConnectSse, type SseMessage } from './sse';

export type ConnStatus = 'connecting' | 'open' | 'closed' | 'unauthorized';

export interface WsLike {
  send: (data: string) => void;
  close: () => void;
  /** 断线回调：浏览器 WebSocket 与测试桩都可选实现。 */
  onclose?: ((ev?: unknown) => void) | null;
  onopen?: ((ev?: unknown) => void) | null;
}

export interface ConnectionOptions {
  baseUrl?: string;
  token: string;
  /** 观察模式：订阅指定会话的 /events（服务端按会话总线补发）。 */
  sessionId?: string;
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
  private wsTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private gap = false;
  /** 每次 start/reconnect 自增；旧循环发现代际变化就退出，避免双重循环。 */
  private epoch = 0;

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

  start(initialLastEventId?: number): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.epoch += 1;
    if (initialLastEventId) this.seq.seed(initialLastEventId);
    this.stopCtrl = new AbortController();
    this.openWs();
    void this.sseLoop(this.stopCtrl.signal, this.epoch);
  }

  /** 网络恢复时立即重连（打断当前的退避等待），不必等 SSE 心跳超时。 */
  reconnect(): void {
    if (this.stopped) return;
    this.epoch += 1;
    const epoch = this.epoch;
    this.stopCtrl?.abort();
    this.stopCtrl = new AbortController();
    this.openWs();
    void this.sseLoop(this.stopCtrl.signal, epoch);
  }

  stop(): void {
    this.stopped = true;
    this.epoch += 1;
    this.stopCtrl?.abort();
    if (this.wsTimer) {
      clearTimeout(this.wsTimer);
      this.wsTimer = null;
    }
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
    if (this.stopped) return;
    // 浏览器 WebSocket 不能带 Authorization 头：令牌走 query（服务端只认回环）
    const wsUrl = `${this.opts.baseUrl.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(this.opts.token)}`;
    const ws = this.opts.openWs(wsUrl);
    this.ws = ws;
    // WS 断开不会自动重连：不重连的话，断网恢复后追问/停止这些上行消息会静默丢失
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped) return;
      this.wsTimer = setTimeout(() => this.openWs(), BASE_DELAY);
    };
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

  private async sseLoop(signal: AbortSignal, epoch: number): Promise<void> {
    let delay = BASE_DELAY;
    while (!this.stopped && epoch === this.epoch) {
      this.opts.onStatus?.('connecting');
      const lastId = this.seq.lastEventId;
      const sessionQuery = this.opts.sessionId ? `?session=${encodeURIComponent(this.opts.sessionId)}` : '';
      try {
        await this.opts.connectSse({
          url: `${this.opts.baseUrl}/events${sessionQuery}`,
          token: this.opts.token,
          lastEventId: lastId != null ? String(lastId) : undefined,
          signal,
          onMessage: (m) => this.handleMessage(m),
          onOpen: () => this.opts.onStatus?.('open'),
        });
      } catch (e) {
        // 401 是令牌问题：重试多少次都不会好，直接停下来让 App 提示重新打开
        if (e instanceof SseHttpError && e.status === 401) {
          this.opts.onStatus?.('unauthorized');
          this.stopped = true;
          break;
        }
        // 其余（网络错误/5xx）走退避
      }
      if (this.stopped || epoch !== this.epoch) break;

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
