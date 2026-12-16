import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, MantineProvider, Text } from '@mantine/core';
import { Shell, type LinkState } from './components/Shell';
import { TerminalPanel } from './components/TerminalPanel';
import { Timeline } from './components/Timeline';
import { Composer } from './components/Composer';
import { Banner } from './components/Banner';
import { StatusBar } from './components/StatusBar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TodoPanel } from './components/TodoPanel';
import { Connection } from './lib/connection';
import { createApi, ApiError } from './lib/api';
import { readToken, stripToken } from './lib/token';
import { decide, type Decision } from './lib/approval';
import { sessionToMarkdown } from './export/markdown';
import { downloadMarkdown, exportFilename } from './export/download';
import { flashBanner } from './lib/flash';
import { openObserveWindow, parseObserve } from './lib/observe';
import { useSessionStore } from './stores/session';
import { useStreamStore } from './stores/stream';
import { reduceTodos } from './stores/reduce';
import { useUiStore } from './stores/ui';
import { resolveColorScheme, theme } from './theme';
import type { Answer } from './components/QuestionCard';
import type {
  Checkpoint,
  CommandsPayload,
  ConnectedPayload,
  ContextUsagePayload,
  Envelope,
  SearchHit,
  SearchMatch,
} from './types/protocol';

// 桌面壳用 nativeTheme 控制 prefers-color-scheme；浏览器可用 ?theme=light|dark 强制（压过 localStorage）。
const requestedScheme = resolveColorScheme(new URLSearchParams(window.location.search).get('theme'));
const schemeProps =
  requestedScheme === 'auto'
    ? ({ defaultColorScheme: 'auto' } as const)
    : ({ forceColorScheme: requestedScheme } as const);

/** 主窗口把"当前会话"写在这里，观察窗靠它判断自己是否已不在主窗口（D3）。 */
const ACTIVE_SESSION_KEY = 'mewcode.activeSession';

/**
 * 搜索结果跳转的高亮：仓库没有全局 CSS 文件（且本任务只允许改四个文件），
 * 就在本文件里就地注入一次样式，块元素加 class 1.5s 即高亮。
 */
const JUMP_HIGHLIGHT_CLASS = 'mewcode-search-jump';
let jumpHighlightStyleInjected = false;
function ensureJumpHighlightStyle(): void {
  if (jumpHighlightStyleInjected) return;
  jumpHighlightStyleInjected = true;
  const style = document.createElement('style');
  style.textContent = `.${JUMP_HIGHLIGHT_CLASS}{outline:2px solid var(--mantine-color-yellow-5);outline-offset:2px;border-radius:6px;}`;
  document.head.appendChild(style);
}

/**
 * 搜索跳转定位：只认 Timeline 块根节点上的 data-record。
 * 别按 Mantine ScrollArea 的内部层级（viewport > content > Stack）或子节点序号
 * 取元素——Mantine 9 下 viewport.firstElementChild 是 content div，Stack 只有一个
 * 子节点，序号 0 会拿到整个 Stack、1 以后全是 undefined。
 */
export function findRecordElement(viewport: HTMLElement | null, record: number): HTMLElement | null {
  if (!viewport) return null;
  return viewport.querySelector<HTMLElement>(`[data-record="${record}"]`);
}

/**
 * 事件入口：待办走会话 store（整表替换），其余交给时间线 reducer。
 * 放在模块级，避免 effect 依赖一个每次渲染都新建的闭包。
 */
function ingestEvent(env: Envelope): void {
  if (env.type === 'todo_update') {
    const store = useSessionStore.getState();
    store.setTodos(reduceTodos(store.todos, env));
    return;
  }
  useStreamStore.getState().apply(env);
}

/** checkpoint 帧 → 检查点；脏帧给安全默认值，别让时间线标记把整页带崩。 */
function checkpointFromPayload(data: unknown): Checkpoint | null {
  const raw = data as Partial<Checkpoint> | null | undefined;
  if (!raw || typeof raw.id !== 'number' || !Number.isFinite(raw.id)) return null;
  return {
    id: raw.id,
    recordCount: Number(raw.recordCount ?? 0),
    userText: String(raw.userText ?? ''),
    ts: Number(raw.ts ?? 0),
    files: Array.isArray(raw.files) ? raw.files.map((file) => String(file)) : [],
  };
}

export default function App() {
  const [seed] = useState(() => Number(new URLSearchParams(window.location.search).get('seed') ?? 0));
  /** 观察窗（spec AC-B5）：只读、固定目标会话、不开 WS 上行。 */
  const [observe] = useState(() => parseObserve(window.location.search));
  /** 主窗口当前会话写在 localStorage，观察窗据此判断自己是否"未活动"。 */
  const [mainActive, setMainActive] = useState<string | null>(() => {
    if (!observe.enabled) return null;
    try {
      return window.localStorage.getItem(ACTIVE_SESSION_KEY);
    } catch {
      return null;
    }
  });
  const [token] = useState(() => {
    const t = readToken(window.location.search);
    if (t) window.history.replaceState(null, '', `${window.location.pathname}${stripToken(window.location.search)}`);
    return t;
  });
  const [link, setLink] = useState<LinkState>('offline');
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [banner, setBanner] = useState<string | null>(null);
  /**
   * 「上一轮还在执行」是一次性告警：那一轮真结束（turn_complete/loop_complete）、
   * 或下一次发送成功后就该消失；旧实现只在连接重新打开时清，
   * 回滚后连发两次触发的 409 提示会一直挂在头顶。
   */
  function clearBusyBanner() {
    setBanner((current) => (current && current.includes('上一轮还在执行') ? null : current));
  }
  const [terminalOpen, setTerminalOpen] = useState(false);
  /** 检查点地图：replay 的 checkpoint 帧先填，历史加载后再用 /checkpoints 对齐。 */
  const [checkpoints, setCheckpoints] = useState<Record<number, Checkpoint>>({});
  /** 搜索命中后的落点：等目标会话历史回放完成再滚动，避免切会话途中跳到旧时间线。 */
  const [anchor, setAnchor] = useState<{ sessionId: string; record: number } | null>(null);
  /** 当前 blocks 属于哪个会话：历史回放完成后才更新，作为「时间线已就绪」的信号。 */
  const [loadedSessionId, setLoadedSessionId] = useState<string | null>(null);

  // Ctrl+` 开关终端面板（spec AC-M4-C1）；只读观察窗不接管
  const readOnlyForKeys = observe.enabled;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (readOnlyForKeys) return;
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key === '`') {
        event.preventDefault();
        setTerminalOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readOnlyForKeys]);
  /** 计划模式徽章：/plan 进入时后端广播 mode=plan，ExitPlanMode 成功后广播 mode=default。 */
  const [planActive, setPlanActive] = useState(false);

  const currentId = useSessionStore((s) => s.currentId);
  const sessions = useSessionStore((s) => s.sessions);
  const hasTodos = useSessionStore((s) => s.todos.length > 0);
  const setSessions = useSessionStore((s) => s.setSessions);
  const setCurrent = useSessionStore((s) => s.setCurrent);
  const blocks = useStreamStore((s) => s.blocks);
  /** 本轮已发送但还没出首字：时间线尾部显示「等待模型响应」占位。 */
  const awaitingFirstEvent = useStreamStore((s) => s.awaitingFirstEvent);

  const pushLocal = useStreamStore((s) => s.pushLocal);
  const commands = useUiStore((s) => s.commands);
  const setCommands = useUiStore((s) => s.setCommands);
  const setPhase = useUiStore((s) => s.setPhase);
  const setLastError = useUiStore((s) => s.setLastError);
  const phase = useUiStore((s) => s.phase);
  const usage = useUiStore((s) => s.usage);
  const setUsage = useUiStore((s) => s.setUsage);
  const usageTotals = useUiStore((s) => s.usageTotals);
  const setUsageTotals = useUiStore((s) => s.setUsageTotals);
  const contextUsage = useUiStore((s) => s.contextUsage);
  const setContextUsage = useUiStore((s) => s.setContextUsage);

  const api = useMemo(() => createApi(token), [token]);
  const connRef = useRef<Connection | null>(null);
  /** 服务端当前活跃会话；与 currentId 不一致时先 activate 再连 SSE。 */
  const serverSessionRef = useRef<string | null>(null);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  /** 时间线根节点：搜索跳转按块序号定位 DOM 用。 */
  const timelineRef = useRef<HTMLDivElement>(null);
  /** 历史加载/检查点刷新定义在连接 effect 里（共享 cancelled 与 conn）；回滚在 effect 外复用，故用 ref 暴露。 */
  const loadHistoryRef = useRef<((sessionId: string) => Promise<void>) | null>(null);
  const refreshCheckpointsRef = useRef<((sessionId: string) => Promise<void>) | null>(null);
  const refreshUsageRef = useRef<((sessionId: string) => Promise<void>) | null>(null);

  // 主窗口把当前会话同步到 localStorage；观察窗监听 storage 事件判断"未活动"
  useEffect(() => {
    if (observe.enabled || !currentId) return;
    try {
      window.localStorage.setItem(ACTIVE_SESSION_KEY, currentId);
    } catch {
      /* 隐私模式写不了就退化成永远"活动" */
    }
  }, [currentId, observe.enabled]);

  useEffect(() => {
    if (!observe.enabled) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === ACTIVE_SESSION_KEY) setMainActive(e.newValue);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [observe.enabled]);

  /** 观察窗的目标会话不是主窗口当前会话 → 显示"未活动"。 */
  const observeInactive = observe.enabled && mainActive !== null && mainActive !== observe.sessionId;

  // 1) 会话列表：拿到"服务端当前会话"，首次进入时把它设为 currentId
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void (async () => {
      try {
        const list = await api.listSessions();
        if (cancelled) return;
        setSessions(list);
        const active = list.find((s) => s.current)?.sessionId ?? null;
        serverSessionRef.current = active;
        if (observe.enabled && observe.sessionId) {
          // 观察窗固定在被观察会话，不管服务端当前活跃的是哪个
          setCurrent(observe.sessionId);
          return;
        }
        if (!useSessionStore.getState().currentId) {
          const id = active ?? list[0]?.sessionId ?? null;
          if (id) setCurrent(id);
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setLink('unauthorized');
      }
      if (!cancelled) {
        void api
          .healthz()
          .then(() => setLink((l) => (l === 'offline' ? 'reconnecting' : l)))
          .catch(() => setLastError('无法连接后端，请确认 mewcode --remote 已启动'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, api, setSessions, setCurrent, setLastError]);

  // 2) 当前会话：切换 → activate → 拉历史 → 从最新 seq 接 SSE
  useEffect(() => {
    if (!token || !currentId) return;
    let cancelled = false;
    setDecisions({});
    setPhase('idle');

    async function refreshSessions() {
      try {
        const list = await api.listSessions();
        if (!cancelled) setSessions(list);
      } catch {
        /* 列表刷新失败不打断对话 */
      }
    }

    const conn = new Connection({
      token,
      sessionId: observe.enabled ? (observe.sessionId ?? undefined) : undefined,
      onEvent: (env) => {
        if (env.type === 'connected') {
          // /resume 与 /clear 会在服务端换会话（新 sessionId / 新事件总线），并把当前会话
          // 通过旧总线上的 connected 广播过来。主窗口据此切 currentId → 触发下面的 effect
          // 重新拉历史并重连到新总线；观察窗固定跟随被观察会话，不跟随服务端活动会话。
          const session = (env.data as Partial<ConnectedPayload> | null)?.session;
          if (
            !observe.enabled &&
            typeof session === 'string' &&
            session.length > 0 &&
            session !== currentId
          ) {
            // 服务端已经切过去了：记下来，避免下面的 effect 再发一次多余的 activate
            serverSessionRef.current = session;
            setCurrent(session);
          }
          return;
        }
        if (env.type === 'commands') {
          const payload = env.data as unknown as CommandsPayload;
          setCommands((payload.commands ?? []).map((c) => ({ name: c.name, description: c.description ?? '' })));
          return;
        }
        if (env.type === 'usage') {
          const u = env.data as { inputTokens?: number; outputTokens?: number };
          setUsage({ input: u.inputTokens ?? 0, output: u.outputTokens ?? 0 });
          return;
        }
        if (env.type === 'mode') {
          setPlanActive((env.data as { mode?: string } | null)?.mode === 'plan');
          return;
        }
        if (env.type === 'checkpoint') {
          const checkpoint = checkpointFromPayload(env.data);
          if (checkpoint) setCheckpoints((map) => ({ ...map, [checkpoint.id]: checkpoint }));
          ingestEvent(env);
          return;
        }
        if (env.type === 'context_usage') {
          const c = env.data as Partial<ContextUsagePayload> | null;
          setContextUsage(
            c && typeof c.used === 'number' && typeof c.window === 'number'
              ? { used: c.used, window: c.window }
              : null,
          );
          return;
        }
        if (env.type === 'rewind') {
          // 回滚后 id 更大的检查点都已失效：从地图里删掉；兜底列表再拉一次对齐服务端
          const rewindId = Number((env.data as { id?: number } | null)?.id);
          if (Number.isFinite(rewindId)) {
            setCheckpoints((map) => {
              const kept: Record<number, Checkpoint> = {};
              for (const [key, value] of Object.entries(map)) {
                if (Number(key) <= rewindId) kept[Number(key)] = value;
              }
              return kept;
            });
            void refreshCheckpointsRef.current?.(currentId);
          }
          ingestEvent(env);
          return;
        }
        if (env.type === 'stream_text') {
          setPhase('streaming');
          clearBusyBanner();
        }
        if (env.type === 'turn_complete' || env.type === 'loop_complete') {
          setPhase('idle');
          clearBusyBanner();
          void refreshSessions();
          // 一轮结束后刷新「累计」：新会话/新写入的 .usage.jsonl 只有服务端知道，
          // 只在打开会话时拉一次会一直停在 0（验收 C1 的回归点）。
          if (env.type === 'loop_complete' && !observe.enabled) {
            void refreshUsageRef.current?.(currentId);
          }
        }
        ingestEvent(env);
      },
      onStatus: (s) => {
        if (s === 'unauthorized') {
          setLink('unauthorized');
          return;
        }
        setLink(s === 'open' ? 'online' : 'reconnecting');
        if (s === 'connecting' && blocksRef.current.length > 0) setBanner('连接断开，正在重连…');
        if (s === 'open') setBanner(null);
      },
      onResync: () => setBanner('事件出现缺口，正在重新同步…'),
    });
    connRef.current = conn;

    /** 检查点兜底列表：replay 里没有 checkpoint 帧的老会话也保持地图与服务端一致。 */
    async function refreshCheckpoints(sessionId: string) {
      try {
        const list = await api.listCheckpoints(sessionId);
        if (!cancelled) setCheckpoints(Object.fromEntries(list.map((cp) => [cp.id, cp])));
      } catch {
        /* 检查点列表拿不到不打断对话；时间线只是少一层兜底 */
      }
    }

    /** 拉服务端权威累计用量；状态栏「累计」以此为准，失败回退 0 不猜数。 */
    async function refreshUsage(sessionId: string) {
      try {
        const report = await api.usage(sessionId);
        if (!cancelled) setUsageTotals(report.totals);
      } catch {
        if (!cancelled) setUsageTotals({ input: 0, output: 0 });
      }
    }

    /** 拉历史 → 重放 → 接 SSE。初始进入与回滚成功后都走这里，重放前先 reset 避免重复入块。 */
    async function loadHistory(sessionId: string) {
      try {
        useStreamStore.getState().reset();
        useSessionStore.getState().setTodos([]);
        setUsage(null);
        setUsageTotals({ input: 0, output: 0 });
        setContextUsage(null);
        setLoadedSessionId(null);
        const history = await api.history(sessionId);
        if (cancelled) return;
        history.events.forEach((env) => ingestEvent(env));
        // 刷新/切会话后保留最近一次用量与上下文占用（否则状态栏回到"本轮 —"）
        let restoredUsage = false;
        let restoredContext = false;
        for (let i = history.events.length - 1; i >= 0 && !(restoredUsage && restoredContext); i--) {
          const env = history.events[i]!;
          if (!restoredUsage && env.type === 'usage') {
            const u = env.data as { inputTokens?: number; outputTokens?: number };
            setUsage({ input: u.inputTokens ?? 0, output: u.outputTokens ?? 0 });
            restoredUsage = true;
          } else if (!restoredContext && env.type === 'context_usage') {
            const c = env.data as Partial<ContextUsagePayload> | null;
            if (c && typeof c.used === 'number' && typeof c.window === 'number') {
              setContextUsage({ used: c.used, window: c.window });
              restoredContext = true;
            }
          }
        }
        // 累计用量以服务端 totals 为准：拉一次后不再把 usage 事件增量相加（run 快照会重复计数）。
        // 加载完成前状态栏「累计」为 0；失败也回退 0，不猜数。
        await refreshUsage(sessionId);
        if (cancelled) return;
        // 刷新后旧审批/追问卡按服务端结算记录置灰，按钮不再出现
        const settled: Record<string, Decision> = {};
        for (const [id, verdict] of Object.entries(history.settledPermissions ?? {})) {
          settled[id] = verdict === 'deny' ? 'deny' : 'allow';
        }
        for (const id of Object.keys(history.settledQuestions ?? {})) {
          settled[id] = 'settled';
        }
        setDecisions(settled);
        conn.start(history.seq);
        await refreshCheckpoints(sessionId);
        if (cancelled) return;
        // 历史 + 检查点都回放完：时间线现在确实是这个会话的 blocks 了
        setLoadedSessionId(sessionId);
      } catch (e) {
        if (cancelled) return;
        // 跳转失败就别留 pending 锚点，否则以后手动进这个会话会莫名滚动
        setAnchor((pending) => (pending && pending.sessionId === sessionId ? null : pending));
        if (e instanceof ApiError && e.status === 401) {
          setLink('unauthorized');
          return;
        }
        if (e instanceof ApiError && e.status === 409) {
          flashBanner(setBanner, '上一轮还在执行，等它结束再切换会话');
          // 切换没生效：把侧栏选中项退回服务端仍在跑的会话，否则界面与实际会话不一致
          if (serverSessionRef.current) setCurrent(serverSessionRef.current);
          return;
        }
        if (e instanceof ApiError && e.status === 404) {
          // 会话在服务端已不存在（重启过/被清掉）：拉一次列表回到服务端当前会话
          if (observe.enabled) {
            setBanner('被观察的会话不存在或已结束');
            conn.start(undefined);
            return;
          }
          const list = await api.listSessions().catch(() => []);
          const active = list.find((s) => s.current)?.sessionId ?? list[0]?.sessionId;
          if (active && active !== currentId) {
            setCurrent(active);
            return;
          }
        }
        setLastError(e instanceof Error ? e.message : String(e));
        // 会话同步失败也不能把实时流丢掉：仍然接 SSE，至少后续事件能上屏
        useStreamStore.getState().reset();
        useSessionStore.getState().setTodos([]);
        conn.start(undefined);
      }
    }
    loadHistoryRef.current = loadHistory;
    refreshCheckpointsRef.current = refreshCheckpoints;
    refreshUsageRef.current = refreshUsage;

    void (async () => {
      try {
        if (!observe.enabled && serverSessionRef.current !== currentId) {
          const switched = await api.activateSession(currentId);
          serverSessionRef.current = switched.sessionId;
        }
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) {
          setLink('unauthorized');
          return;
        }
        if (e instanceof ApiError && e.status === 409) {
          flashBanner(setBanner, '上一轮还在执行，等它结束再切换会话');
          // 切换没生效：把侧栏选中项退回服务端仍在跑的会话，否则界面与实际会话不一致
          if (serverSessionRef.current) setCurrent(serverSessionRef.current);
          // 搜索跳转也一并放弃：切不过去就不该等它
          setAnchor(null);
          return;
        }
        // 其他激活失败不在这里收尾：下面的 loadHistory 还会试着拉历史并接上实时流
      }
      await loadHistory(currentId);
    })();

    return () => {
      cancelled = true;
      conn.stop();
      connRef.current = null;
      loadHistoryRef.current = null;
      refreshCheckpointsRef.current = null;
      refreshUsageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, currentId]);

  /**
   * 搜索跳转落点：目标会话历史回放完（loadedSessionId 对齐）后，
   * 取第一个 record >= 锚点的块滚到视口中间并高亮 1.5s；找不到只给提示。
   */
  useEffect(() => {
    if (!anchor || anchor.sessionId !== currentId || loadedSessionId !== anchor.sessionId) return;
    const target = blocks.find((b) => typeof b.record === 'number' && b.record >= anchor.record)?.record;
    setAnchor(null);
    if (typeof target !== 'number' || !revealBlock(target)) {
      flashBanner(setBanner, '已打开会话；该消息较早，请向上翻阅');
    }
    // revealBlock 每次渲染都是新函数，放进依赖只会无限重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, blocks, currentId, loadedSessionId]);

  /**
   * 按 record 号定位时间线里的块元素（Timeline 已把 data-record 放在每块根节点）。
   * 找不到才算"该消息较早"；DOM 结构变化不再影响落点。滚动与高亮样式保持原样。
   */
  function revealBlock(record: number): boolean {
    const viewport = timelineRef.current?.querySelector<HTMLElement>('.mantine-ScrollArea-viewport') ?? null;
    const el = findRecordElement(viewport, record);
    if (!el) return false;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center' });
    } else if (viewport) {
      // 没有 scrollIntoView 时退回按 offsetTop 滚到视口中部
      viewport.scrollTop = Math.max(0, el.offsetTop - viewport.clientHeight / 2);
    }
    ensureJumpHighlightStyle();
    el.classList.add(JUMP_HIGHLIGHT_CLASS);
    window.setTimeout(() => el.classList.remove(JUMP_HIGHLIGHT_CLASS), 1500);
    return true;
  }

  /** 返回 true=服务端已接受（输入框可清空），false=没发出去（前端恢复草稿）。 */
  async function handleSend(text: string): Promise<boolean> {
    if (observe.enabled) {
      flashBanner(setBanner, '观察窗只读，不能发送消息');
      return false;
    }
    if (!token) return false;
    // 不做本地回显：服务端会发 replay_user（入缓冲，刷新后也能回放），
    // 本地再 push 一次就会出现"发一次显示两次"。
    try {
      await api.sendMessage(text);
      setLastError(null);
      clearBusyBanner();
      // 服务端已受理：到第一个思考/正文/工具事件之前界面会是静止的，先挂占位
      useStreamStore.getState().beginTurn();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        flashBanner(setBanner, '上一轮还在执行，等它结束再发');
        return false;
      }
      const msg = e instanceof Error ? e.message : String(e);
      setLastError(msg);
      pushLocal({ kind: 'error', text: `发送失败：${msg}` });
      return false;
    }
  }

  async function handleNewSession() {
    try {
      const created = await api.createSession();
      serverSessionRef.current = created.sessionId;
      setCurrent(created.sessionId);
      // 新建的会话还没落盘，列表不会自己出现它：主动刷新一次
      const list = await api.listSessions();
      setSessions(list);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        flashBanner(setBanner, '上一轮还在执行，等它结束再新建会话');
        return;
      }
      setLastError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleDecide(id: string, decision: Decision) {
    if (observe.enabled) {
      flashBanner(setBanner, '观察窗只读，不能审批');
      return;
    }
    setDecisions((d) => decide({ decided: d }, id, decision).decided);
    try {
      await api.settleApproval(id, decision);
    } catch (e) {
      // 409 = 已经在别处结算（幂等），不算失败
      const msg = e instanceof Error ? e.message : String(e);
      if (!/already_settled|409/.test(msg)) setLastError(`审批提交失败：${msg}`);
    }
  }

  function handleAnswer(id: string, answers: Answer[]) {
    if (observe.enabled) {
      flashBanner(setBanner, '观察窗只读，不能回答提问');
      return;
    }
    // 后端 AskUserTool 要 {问题: 答案} 的 map；发数组会被 Jackson 当 List 而静默丢弃
    const payload = Object.fromEntries(answers.map((a) => [a.question, a.answer]));
    // 后端 WS 帧格式是 {type, data}；漏掉 data 这层，服务端会当空帧静默丢弃
    const sent = connRef.current?.sendUp({ type: 'ask_user_response', data: { id, answers: payload } });
    if (!sent) {
      setLastError('连接已断开，答案还没发出——等顶部显示"已连接"后再点提交');
      return;
    }
    setDecisions((d) => decide({ decided: d }, id, 'allow').decided);
  }

  /**
   * 三档回滚：真正回滚后按服务端返回的 changedFiles 说清动了哪些文件。
   *
   * 预览只对会动文件的两档有意义（确认区里没法展示——onRewind 要等确认后才触发），
   * 失败也不阻断；conversation_only 服务端不改文件，直接跳过预览。
   * 成功后不在这里 reset：loadHistory 重放前自己会 reset，外层多清一次只会在
   * 回滚请求期间切会话时把新会话时间线清空且不重载。
   */
  async function handleRewind(checkpoint: Checkpoint, mode: string) {
    if (observe.enabled) {
      flashBanner(setBanner, '观察窗只读，不能回滚');
      return;
    }
    if (!currentId) return;
    const target = checkpoints[checkpoint.id] ?? checkpoint;
    // 只恢复对话不动文件：无需文件预览
    let previewFailed = false;
    if (mode !== 'conversation_only') {
      try {
        await api.previewCheckpoint(currentId, target.id);
      } catch {
        // 预览失败不阻断回滚，只在文案里降级说明明细不可用
        previewFailed = true;
      }
    }
    try {
      const result = await api.rewindSession(currentId, target.id, mode);
      // 必须等历史重放完再返回：重放开头会 reset 事件流，
      // 若用户紧接着发消息，那条 replay_user/回复会被 reset 抹掉（表现为"消息被吞"）。
      await loadHistoryRef.current?.(currentId);
      clearBusyBanner();
      // 以服务端实际还原的文件为准：预览列出的是"有差异的文件"，与档位无关
      flashBanner(
        setBanner,
        mode === 'conversation_only'
          ? '已回滚：只恢复了对话，文件保持现状'
          : result.changedFiles.length === 0
            ? '已回滚：这次没有文件改动'
            : `已回滚：已还原 ${result.changedFiles.length} 个文件${previewFailed ? '（文件明细不可用）' : ''}`,
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        flashBanner(setBanner, '正在生成，稍后再回滚');
        return;
      }
      if (e instanceof ApiError && e.status === 410) {
        flashBanner(setBanner, '该检查点已过期');
        // 过期检查点不该留在时间线上让人反复点
        void refreshCheckpointsRef.current?.(currentId);
        return;
      }
      setLastError(e instanceof Error ? e.message : String(e));
    }
  }

  /** 停止当前生成：后端打断 streamThread，已生成内容保留。 */
  function handleStop() {
    if (observe.enabled) return;
    const sent = connRef.current?.sendUp({ type: 'cancel' });
    if (!sent) {
      setLastError('连接已断开，停止指令还没发出');
      return;
    }
    // 先本地收尾：不等后端回 loop_complete，"停止"立即变回"发送"，可以接着聊
    setPhase('idle');
    useStreamStore.getState().endWait();
  }

  /** 压测：往时间线灌 n 个本地工具块（只影响前端，不发给后端）。 */
  function seedBlocks(n: number) {
    for (let i = 0; i < n; i++) {
      const id = `${Date.now()}-${i}`;
      pushLocal({ kind: 'tool', toolId: `seed-${id}`, toolName: 'Bash', args: { command: 'echo seed' }, output: 'ok', elapsed: 1 });
    }
  }

  // 压测入口：?seed=1000 打开时自动灌 1000 块（侧栏按钮已按用户要求移除）
  useEffect(() => {
    if (seed) seedBlocks(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  // 浏览器告诉我们断网/恢复时立刻反映到徽章，不等 SSE 心跳超时
  useEffect(() => {
    const offline = () => setLink('reconnecting');
    const online = () => {
      setLink('reconnecting');
      connRef.current?.reconnect();
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);

  if (!token) {
    return (
      <MantineProvider theme={theme} {...schemeProps}>
        <Box p="xl">
          <Text fw={700} mb="xs">
            mewcode web
          </Text>
          <Text size="sm" c="dimmed">
            缺少访问令牌：请用启动日志里的完整地址打开（形如 http://127.0.0.1:5200/?token=…），或先设置 localStorage 的 mewcode.token。
          </Text>
        </Box>
      </MantineProvider>
    );
  }

  if (link === 'unauthorized') {
    return (
      <MantineProvider theme={theme} {...schemeProps}>
        <Box p="xl">
          <Text fw={700} mb="xs">
            令牌无效或已过期
          </Text>
          <Text size="sm" c="dimmed" mb="sm">
            后端每次启动都会换新令牌。请复制启动日志里的
            <Text component="span" ff="monospace" size="sm">
              {' Remote UI: http://127.0.0.1:<端口>/?token=… '}
            </Text>
            整行打开（旧页面地址里的令牌已失效）。
          </Text>
          <Text size="sm" c="dimmed">
            如果是从旧标签页刷新过来的，本地缓存的令牌不会自动更新——关掉这个标签，用新地址重开即可。
          </Text>
        </Box>
      </MantineProvider>
    );
  }

  const handleExport = async () => {
    const title = sessions.find((s) => s.sessionId === currentId)?.title;
    try {
      const result = await downloadMarkdown(
        exportFilename(title),
        sessionToMarkdown(blocks, { title, exportedAt: new Date(), decisions }),
      );
      if (!result.saved && result.error) {
        setLastError(`导出失败：${result.error}`);
      } else if (result.saved && result.path) {
        flashBanner(setBanner, `已导出：${result.path}`);
      }
    } catch (e) {
      setLastError(`导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** 右键会话 → 打开只读观察窗（桌面壳走 IPC，浏览器退化为新标签页）。 */
  async function handleObserve(sessionId: string) {
    try {
      await openObserveWindow(sessionId, { token, baseUrl: window.location.origin });
    } catch (e) {
      setLastError(`打开观察窗失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** 搜索命中：同会话直接落锚点；跨会话先切会话，等历史回放完由上面的 effect 落点。 */
  function handleOpenSearchHit(hit: SearchHit, match: SearchMatch) {
    if (observe.enabled) {
      flashBanner(setBanner, '观察窗只读，不能切换会话');
      return;
    }
    setAnchor({ sessionId: hit.sessionId, record: match.record });
    if (hit.sessionId !== currentId) setCurrent(hit.sessionId);
  }

  return (
    <MantineProvider theme={theme} {...schemeProps}>
      <ErrorBoundary>
        <Shell
          link={link}
          readOnly={observe.enabled}
          onObserve={(id) => void handleObserve(id)}
          onOpenSearchHit={observe.enabled ? undefined : handleOpenSearchHit}
          onSearch={api.search}
          onNewSession={() => void handleNewSession()}
          onExport={handleExport}
          terminalOpen={terminalOpen}
          onToggleTerminal={observe.enabled ? undefined : () => setTerminalOpen((open) => !open)}
          terminal={
            !observe.enabled && terminalOpen && token && currentId ? (
              <TerminalPanel sessionId={currentId} token={token} onClose={() => setTerminalOpen(false)} />
            ) : null
          }
          // 待办面板只在模型真的规划了任务后出现。空着的时候不占 280px 侧栏，
          // 否则用户会看到一个没有任何说明的空框（m08374 的疑问就是这个）。
          aside={
            hasTodos ? (
              <TodoPanel
                onRequestUpdate={() => {
                  // spec B4：不在这里直接改状态，只把焦点带回输入框
                  document.querySelector<HTMLTextAreaElement>('[data-testid="composer-input"]')?.focus();
                }}
              />
            ) : null
          }
          footer={
            <>
              <StatusBar
                sessionId={currentId}
                blocks={blocks.length}
                usage={usage}
                totals={usageTotals}
                context={contextUsage}
              />
              {observe.enabled ? (
                <Text size="xs" c="dimmed" data-testid="observe-footer">
                  只读观察：不能发送消息、审批或回答提问
                </Text>
              ) : (
                <>
                  {planActive && (
                    <Text size="xs" c="blue" data-testid="plan-mode-hint" px="md" py={4}>
                      计划模式（只读）：只读探索、可写计划文件；让模型调用 ExitPlanMode 结束，或输入 /plan 重新规划
                    </Text>
                  )}
                  <Composer
                  onSend={handleSend}
                  onStop={handleStop}
                  streaming={phase === 'streaming' || awaitingFirstEvent}
                  commands={commands}
                  disabled={!currentId}
                  />
                </>
              )}
            </>
          }
        >
          <Banner text={banner} />
          {observeInactive && (
            <Text size="sm" c="orange" data-testid="observe-inactive" px="md" py={6}>
              未活动：主窗口当前打开的是其他会话；切回本会话后恢复实时
            </Text>
          )}
          <Box ref={timelineRef} onClick={() => undefined} style={{ height: 'calc(100% - 40px)' }}>
            <Timeline
              blocks={blocks}
              decisions={decisions}
              onDecide={handleDecide}
              onAnswer={handleAnswer}
              onRewind={handleRewind}
              waiting={awaitingFirstEvent}
              readOnly={observe.enabled}
            />
          </Box>
        </Shell>
      </ErrorBoundary>
    </MantineProvider>
  );
}
