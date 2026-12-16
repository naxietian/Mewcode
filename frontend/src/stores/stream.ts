import { create } from 'zustand';
import type { Envelope } from '../types/protocol';
import { emptyStream, isFirstOutputEvent, reduceEvent, type Block, type StreamState } from './reduce';

export interface StreamStore extends StreamState {
  /**
   * 已受理发送、但本轮还没有任何产出事件：时间线尾部显示「等待模型响应」占位。
   * 首字可能要等几十秒（服务商排队 / 大上下文），此前界面完全静止，看起来像卡死。
   */
  awaitingFirstEvent: boolean;
  apply: (env: Envelope) => void;
  reset: () => void;
  pushLocal: (block: Omit<Block, 'id'>) => void;
  /** 标记本轮开始等首字：POST /messages 受理成功后调用。 */
  beginTurn: () => void;
  /** 本地收尾（停止 / 发送失败）时撤掉占位，不等服务端事件。 */
  endWait: () => void;
}

export const useStreamStore = create<StreamStore>((set) => ({
  ...emptyStream(),
  awaitingFirstEvent: false,
  apply: (env) =>
    set((s) => {
      const next = reduceEvent(s, env);
      // 第一个产出事件到达即撤占位；控制类事件（replay_user/usage…）不撤。
      return isFirstOutputEvent(env.type) ? { ...next, awaitingFirstEvent: false } : next;
    }),
  reset: () => set({ ...emptyStream(), awaitingFirstEvent: false }),
  pushLocal: (block) =>
    set((s) => ({
      blocks: [...s.blocks, { ...block, id: `b${s.nextId}` }],
      nextId: s.nextId + 1,
    })),
  beginTurn: () => set({ awaitingFirstEvent: true }),
  endWait: () => set({ awaitingFirstEvent: false }),
}));
