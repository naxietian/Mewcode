import type {
  ApprovalsResponse,
  Checkpoint,
  CheckpointPreview,
  Envelope,
  HealthzResponse,
  RewindResult,
  SearchHit,
  SessionInfo,
  UsageReport,
} from '../types/protocol';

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
  listCheckpoints(sessionId: string): Promise<Checkpoint[]>;
  previewCheckpoint(sessionId: string, id: number): Promise<CheckpointPreview>;
  rewindSession(sessionId: string, id: number, mode: string): Promise<RewindResult>;
  search(q: string, limit?: number): Promise<SearchHit[]>;
  usage(sessionId: string): Promise<UsageReport>;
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

    listCheckpoints: async (sessionId: string) => {
      const { checkpoints } = await request<{ checkpoints: Checkpoint[] }>(
        `/sessions/${encodeURIComponent(sessionId)}/checkpoints`,
      );
      return checkpoints;
    },

    previewCheckpoint: (sessionId: string, id: number) =>
      request<CheckpointPreview>(
        `/sessions/${encodeURIComponent(sessionId)}/checkpoints/${encodeURIComponent(String(id))}/preview`,
      ),

    rewindSession: (sessionId: string, id: number, mode: string) =>
      request<RewindResult>(`/sessions/${encodeURIComponent(sessionId)}/rewind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, mode }),
      }),

    search: async (q: string, limit?: number) => {
      const params = new URLSearchParams({ q });
      if (limit != null) params.set('limit', String(limit));
      const { results } = await request<{ results: SearchHit[] }>(`/search?${params.toString()}`);
      return results;
    },

    usage: (sessionId: string) =>
      request<UsageReport>(`/sessions/${encodeURIComponent(sessionId)}/usage`),
  };
}
