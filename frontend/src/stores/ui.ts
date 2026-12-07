import { create } from 'zustand';

export interface CommandInfo {
  name: string;
  description: string;
}

export interface UiState {
  phase: 'idle' | 'streaming';
  commands: CommandInfo[];
  lastError: string | null;
  setPhase: (phase: 'idle' | 'streaming') => void;
  setCommands: (commands: CommandInfo[]) => void;
  setLastError: (error: string | null) => void;
}

export const useUiStore = create<UiState>((set) => ({
  phase: 'idle',
  commands: [],
  lastError: null,
  setPhase: (phase) => set({ phase }),
  setCommands: (commands) => set({ commands }),
  setLastError: (lastError) => set({ lastError }),
}));