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
import type { CommandsPayload, Envelope } from './types/protocol';

// 桌面壳用 nativeTheme 控制 prefers-color-scheme；浏览器可用 ?theme=light|dark 强制（压过 localStorage）。
const requestedScheme = resolveColorScheme(new URLSearchParams(window.location.search).get('theme'));
const schemeProps =
  requestedScheme === 'auto'
    ? ({ defaultColorScheme: 'auto' } as const)
    : ({ forceColorScheme: requestedScheme } as const);

/** 主窗口把"当前会话"写在这里，观察窗靠它判断自己是否已不在主窗口（D3）。 */
const ACTIVE_SESSION_KEY = 'mewcode.activeSession';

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
  const [terminalOpen, setTerminalOpen] = useState(false);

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

  const pushLocal = useStreamStore((s) => s.pushLocal);
  const commands = useUiStore((s) => s.commands);
  const setCommands = useUiStore((s) => s.setCommands);
  const setPhase = useUiStore((s) => s.setPhase);
  const setLastError = useUiStore((s) => s.setLastError);
  const phase = useUiStore((s) => s.phase);
  const usage = useUiStore((s) => s.usage);
  const setUsage = useUiStore((s) => s.setUsage);

  const api = useMemo(() => createApi(token), [token]);
  const connRef = useRef<Connection | null>(null);
  /** 服务端当前活跃会话；与 currentId 不一致时先 activate 再连 SSE。 */
  const serverSessionRef = useRef<string | null>(null);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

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
        if (env.type === 'stream_text') setPhase('streaming');
        if (env.type === 'turn_complete' || env.type === 'loop_complete') {
          setPhase('idle');
          void refreshSessions();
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

    void (async () => {
      try {
        if (!observe.enabled && serverSessionRef.current !== currentId) {
          const switched = await api.activateSession(currentId);
          serverSessionRef.current = switched.sessionId;
        }
        useStreamStore.getState().reset();
        useSessionStore.getState().setTodos([]);
        setUsage(null);
        const history = await api.history(currentId);
        if (cancelled) return;
        history.events.forEach((env) => ingestEvent(env));
        // 刷新/切会话后保留最近一次用量（否则状态栏回到"用量 —"）
        for (let i = history.events.length - 1; i >= 0; i--) {
          const env = history.events[i]!;
          if (env.type === 'usage') {
            const u = env.data as { inputTokens?: number; outputTokens?: number };
            setUsage({ input: u.inputTokens ?? 0, output: u.outputTokens ?? 0 });
            break;
          }
        }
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
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) {
          setLink('unauthorized');
          return;
        }
        if (e instanceof ApiError && e.status === 409) {
          setBanner('上一轮还在执行，等它结束再切换会话');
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
    })();

    return () => {
      cancelled = true;
      conn.stop();
      connRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, currentId]);

  async function handleSend(text: string) {
    if (observe.enabled) {
      setBanner('观察窗只读，不能发送消息');
      return;
    }
    if (!token) return;
    // 不做本地回显：服务端会发 replay_user（入缓冲，刷新后也能回放），
    // 本地再 push 一次就会出现"发一次显示两次"。
    try {
      await api.sendMessage(text);
      setLastError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setBanner('上一轮还在执行，等它结束再发');
        return;
      }
      const msg = e instanceof Error ? e.message : String(e);
      setLastError(msg);
      pushLocal({ kind: 'error', text: `发送失败：${msg}` });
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
        setBanner('上一轮还在执行，等它结束再新建会话');
        return;
      }
      setLastError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleDecide(id: string, decision: Decision) {
    if (observe.enabled) {
      setBanner('观察窗只读，不能审批');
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
      setBanner('观察窗只读，不能回答提问');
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

  return (
    <MantineProvider theme={theme} {...schemeProps}>
      <ErrorBoundary>
        <Shell
          link={link}
          readOnly={observe.enabled}
          onObserve={(id) => void handleObserve(id)}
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
              <StatusBar sessionId={currentId} blocks={blocks.length} usage={usage} />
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
                  streaming={phase === 'streaming'}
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
          <Box onClick={() => undefined} style={{ height: 'calc(100% - 40px)' }}>
            <Timeline
              blocks={blocks}
              decisions={decisions}
              onDecide={handleDecide}
              onAnswer={handleAnswer}
              readOnly={observe.enabled}
            />
          </Box>
        </Shell>
      </ErrorBoundary>
    </MantineProvider>
  );
}
