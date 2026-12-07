import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, MantineProvider, Text } from '@mantine/core';
import { Shell, type LinkState } from './components/Shell';
import { Timeline } from './components/Timeline';
import { Composer } from './components/Composer';
import { Banner } from './components/Banner';
import { Connection } from './lib/connection';
import { createApi } from './lib/api';
import { readToken, stripToken } from './lib/token';
import { decide, type Decision } from './lib/approval';
import { useSessionStore } from './stores/session';
import { useStreamStore } from './stores/stream';
import { useUiStore } from './stores/ui';
import { theme } from './theme';
import type { Answer } from './components/QuestionCard';
import type { CommandsPayload } from './types/protocol';

export default function App() {
  const [token] = useState(() => {
    const t = readToken(window.location.search);
    if (t) window.history.replaceState(null, '', `${window.location.pathname}${stripToken(window.location.search)}`);
    return t;
  });
  const [link, setLink] = useState<LinkState>('offline');
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [banner, setBanner] = useState<string | null>(null);

  const currentId = useSessionStore((s) => s.currentId);
  const setSessions = useSessionStore((s) => s.setSessions);
  const blocks = useStreamStore((s) => s.blocks);
  const apply = useStreamStore((s) => s.apply);
  const pushLocal = useStreamStore((s) => s.pushLocal);
  const commands = useUiStore((s) => s.commands);
  const setCommands = useUiStore((s) => s.setCommands);
  const setPhase = useUiStore((s) => s.setPhase);
  const setLastError = useUiStore((s) => s.setLastError);

  const api = useMemo(() => createApi(token), [token]);
  const connRef = useRef<Connection | null>(null);

  // 连接生命周期：只随 token 变化重建
  useEffect(() => {
    if (!token) return;
    const conn = new Connection({
      token,
      onEvent: (env) => {
        if (env.type === 'commands') {
          const payload = env.data as unknown as CommandsPayload;
          setCommands((payload.commands ?? []).map((c) => ({ name: c.name, description: c.description ?? '' })));
          return;
        }
        if (env.type === 'stream_text') setPhase('streaming');
        if (env.type === 'turn_complete' || env.type === 'loop_complete') setPhase('idle');
        apply(env);
      },
      onStatus: (s) => {
        setLink(s === 'open' ? 'online' : s === 'connecting' ? (link === 'offline' ? 'reconnecting' : 'reconnecting') : 'offline');
        if (s === 'connecting' && blocks.length > 0) setBanner('连接断开，正在重连…');
        if (s === 'open') setBanner(null);
      },
      onResync: () => setBanner('事件出现缺口，正在重新同步…'),
    });
    connRef.current = conn;
    conn.start();

    void api
      .healthz()
      .then(() => setLink((l) => (l === 'offline' ? 'reconnecting' : l)))
      .catch(() => setLastError('无法连接后端，请确认 mewcode --remote 已启动'));
    void api
      .listSessions()
      .then((list) => setSessions(list))
      .catch(() => undefined);

    return () => {
      conn.stop();
      connRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function handleSend(text: string) {
    if (!token) return;
    pushLocal({ kind: 'user', text });
    try {
      await api.sendMessage(text);
      setLastError(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLastError(msg);
      pushLocal({ kind: 'error', text: `发送失败：${msg}` });
    }
  }

  async function handleDecide(id: string, decision: Decision) {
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
    setDecisions((d) => decide({ decided: d }, id, 'allow').decided);
    connRef.current?.sendUp({ type: 'ask_user_response', id, answers: answers.map((a) => a.answer) });
  }

  if (!token) {
    return (
      <MantineProvider theme={theme} defaultColorScheme="dark">
        <Box p="xl">
          <Text fw={700} mb="xs">
            mewcode web
          </Text>
          <Text size="sm" c="dimmed">
            缺少访问令牌：请用启动日志里的地址打开（形如 http://127.0.0.1:5200/?token=…），或先设置 localStorage 的 mewcode.token。
          </Text>
        </Box>
      </MantineProvider>
    );
  }

  return (
    <MantineProvider theme={theme} defaultColorScheme="dark">
      <Shell link={link} footer={<Composer onSend={handleSend} commands={commands} disabled={!currentId} />}>
        <Banner text={banner} />
        <Box onClick={() => undefined} style={{ height: 'calc(100% - 40px)' }}>
          <Timeline blocks={blocks} decisions={decisions} onDecide={handleDecide} onAnswer={handleAnswer} />
        </Box>
      </Shell>
    </MantineProvider>
  );
}