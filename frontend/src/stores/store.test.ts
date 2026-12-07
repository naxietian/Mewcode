import { beforeEach, describe, expect, it } from 'vitest';
import { useSessionStore } from './session';
import { useStreamStore } from './stream';

beforeEach(() => {
  useSessionStore.setState({ token: '', sessions: [], currentId: null, healthy: false });
  useStreamStore.getState().reset();
});

describe('session store', () => {
  it('设置 token / 会话列表时自动选第一个当前会话', () => {
    useSessionStore.getState().setToken('t');
    useSessionStore.getState().setSessions([
      { sessionId: 'a', cwd: '/tmp' },
      { sessionId: 'b', cwd: '/tmp' },
    ]);
    expect(useSessionStore.getState().token).toBe('t');
    expect(useSessionStore.getState().currentId).toBe('a');
  });

  it('已有当前会话时刷新列表不抢焦点', () => {
    useSessionStore.getState().setCurrent('b');
    useSessionStore.getState().setSessions([{ sessionId: 'a', cwd: '/tmp' }]);
    expect(useSessionStore.getState().currentId).toBe('b');
  });
});

describe('stream store', () => {
  it('apply 把事件归并进时间线，reset 清空', () => {
    useStreamStore.getState().apply({ type: 'stream_text', seq: 1, sessionId: 'a', ts: 0, data: { text: 'hi' } });
    expect(useStreamStore.getState().blocks).toHaveLength(1);
    useStreamStore.getState().reset();
    expect(useStreamStore.getState().blocks).toHaveLength(0);
  });
});