import { create } from 'zustand';
import type { SessionInfo, TodoItem } from '../types/protocol';

export interface SessionState {
  token: string;
  sessions: SessionInfo[];
  currentId: string | null;
  healthy: boolean;
  todos: TodoItem[];
  setToken: (token: string) => void;
  setSessions: (sessions: SessionInfo[]) => void;
  setCurrent: (id: string | null) => void;
  setHealthy: (healthy: boolean) => void;
  setTodos: (todos: TodoItem[]) => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  token: '',
  sessions: [],
  currentId: null,
  healthy: false,
  todos: [],
  setToken: (token) => set({ token }),
  setSessions: (sessions) =>
    set((s) => ({
      sessions,
      currentId: s.currentId ?? sessions[0]?.sessionId ?? null,
    })),
  setCurrent: (currentId) => set({ currentId }),
  setHealthy: (healthy) => set({ healthy }),
  setTodos: (todos) => set({ todos }),
}));
