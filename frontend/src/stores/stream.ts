import { create } from 'zustand';
import type { Envelope } from '../types/protocol';
import { emptyStream, reduceEvent, type Block, type StreamState } from './reduce';

export interface StreamStore extends StreamState {
  apply: (env: Envelope) => void;
  reset: () => void;
  pushLocal: (block: Omit<Block, 'id'>) => void;
}

export const useStreamStore = create<StreamStore>((set) => ({
  ...emptyStream(),
  apply: (env) => set((s) => reduceEvent({ blocks: s.blocks, nextId: s.nextId }, env)),
  reset: () => set(emptyStream()),
  pushLocal: (block) =>
    set((s) => ({
      blocks: [...s.blocks, { ...block, id: `b${s.nextId}` }],
      nextId: s.nextId + 1,
    })),
}));