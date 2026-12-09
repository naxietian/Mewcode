import type { ApprovalsResponse, Envelope, HealthzResponse, SessionInfo } from '../types/protocol';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type SettleResult = { ok: true } | { ok: false; reason: 'already_settled' | 'unknown' };

/** 历史回放：seq 是服务端当前最新序号，events 已按 seq 升序。 */
export interface HistoryResponse {
  sessionId: string;
  seq: number;
  events: Envelope[];
  /** 已结算审批：id → allow/deny，用于刷新后把旧卡置灰。 */
  settledPermissions?: Record<string, string>;
  /** 已结算追问：id → answered。 */
  settledQuestions?: Record<string, string>;
}

export interface ApiClient {
  healthz(): Promise<HealthzResponse>;
  listSessions(): Promise<SessionInfo[]>;
  createSession(): Promise<{ sessionId: string; seq: number }>;
  activateSession(sessionId: string): Promise<{ sessionId: string; seq: number }>;
  listApprovals(): Promise<string[]>;
  sendMessage(content: string): Promise<void>;
  settleApproval(id: string, response: string, feedback?: string): Promise<SettleResult>;
  listMessages(): Promise<Envelope[]>;
  history(sessionId: string): Promise<HistoryResponse>;
}

export function createApi(token: string, baseUrl = ''): ApiClient {
  const headers = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
  });

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(baseUrl + path, {
      ...init,
      headers: { ...headers(), ...(init.headers as Record<string, string> | undefined) },
    });
    if (!res.ok) {
      let body: unknown = undefined;
      try {
        body = await res.json();
      } catch {
        /* 非 JSON 错误体不抛解析错误 */
      }
      throw new ApiError(res.status, `HTTP ${res.status}`, body);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  return {
    healthz: () => request<HealthzResponse>('/healthz'),

    listSessions: () => request<SessionInfo[]>('/sessions'),

    createSession: () => request<{ sessionId: string; seq: number }>('/sessions', { method: 'POST' }),

    activateSession: (sessionId: string) =>
      request<{ sessionId: string; seq: number }>(`/sessions/${encodeURIComponent(sessionId)}/activate`, {
        method: 'POST',
      }),

    listApprovals: async () => {
      const { pending } = await request<ApprovalsResponse>('/approvals');
      return pending;
    },

    sendMessage: async (content: string) => {
      await request<unknown>('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
    },

    settleApproval: async (id: string, response: string, feedback?: string) => {
      try {
        await request<unknown>(`/approvals/${encodeURIComponent(id)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(feedback ? { response, feedback } : { response }),
        });
        return { ok: true } as const;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          return { ok: false, reason: 'already_settled' } as const;
        }
        throw e;
      }
    },

    listMessages: () => request<Envelope[]>('/messages'),

    history: (sessionId: string) =>
      request<HistoryResponse>(`/sessions/${encodeURIComponent(sessionId)}/messages`),
  };
}