import { create } from 'zustand';

export interface CommandInfo {
  name: string;
  description: string;
}

export interface Usage {
  input: number;
  output: number;
}

export interface UiState {
  phase: 'idle' | 'streaming';
  commands: CommandInfo[];
  lastError: string | null;
  /** 最近一次 usage 事件；null = 本会话还没收到。 */
  usage: Usage | null;
  setPhase: (phase: 'idle' | 'streaming') => void;
  setCommands: (commands: CommandInfo[]) => void;
  setLastError: (error: string | null) => void;
  setUsage: (usage: Usage | null) => void;
}

export const useUiStore = create<UiState>((set) => ({
  phase: 'idle',
  commands: [],
  lastError: null,
  usage: null,
  setPhase: (phase) => set({ phase }),
  setCommands: (commands) => set({ commands }),
  setLastError: (lastError) => set({ lastError }),
  setUsage: (usage) => set({ usage }),
}));