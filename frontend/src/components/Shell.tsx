/**
 * 应用骨架：顶栏（品牌 + 连接状态）、左侧会话列表、主区时间线、底部输入区。
 * 组件只消费 store，不直接发请求——网络动作统一由 App 装配层注入。
 */
import { AppShell, Badge, Box, Button, Group, ScrollArea, Stack, Text, UnstyledButton } from '@mantine/core';
import type { ReactNode } from 'react';
import { useSessionStore } from '../stores/session';

export type LinkState = 'online' | 'reconnecting' | 'offline' | 'unauthorized';

export function statusLabel(state: LinkState): string {
  switch (state) {
    case 'online':
      return '已连接';
    case 'reconnecting':
      return '重连中…';
    case 'unauthorized':
      return '令牌无效';
    default:
      return '未连接';
  }
}

export function Shell(props: {
  link: LinkState;
  children: ReactNode;
  footer?: ReactNode;
  onNewSession?: () => void;
  /** 压测入口：往时间线灌 N 个本地块，不发后端。 */
  onSeed?: (n: number) => void;
}) {
  const sessions = useSessionStore((s) => s.sessions);
  const currentId = useSessionStore((s) => s.currentId);
  const setCurrent = useSessionStore((s) => s.setCurrent);

  return (
    <AppShell header={{ height: 48 }} navbar={{ width: 240, breakpoint: 'sm' }} padding="sm">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Text fw={700}>mewcode</Text>
          <Badge color={props.link === 'online' ? 'teal' : props.link === 'reconnecting' ? 'yellow' : 'gray'} variant="light">
            {statusLabel(props.link)}
          </Badge>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        <Text size="xs" c="dimmed" mb="xs">
          会话
        </Text>
        <Button
          size="compact-sm"
          variant="light"
          mb="xs"
          fullWidth
          data-testid="new-session"
          onClick={() => props.onNewSession?.()}
        >
          ＋ 新会话
        </Button>
        <Button
          size="compact-xs"
          variant="subtle"
          color="gray"
          mb="xs"
          fullWidth
          data-testid="seed-1000"
          onClick={() => props.onSeed?.(1000)}
        >
          压测：+1000 块
        </Button>
        <ScrollArea>
          <Stack gap={2}>
            {sessions.length === 0 && (
              <Text size="sm" c="dimmed">
                还没有会话
              </Text>
            )}
            {sessions.map((s) => (
              <UnstyledButton
                key={s.sessionId}
                data-testid="session-item"
                data-active={s.sessionId === currentId}
                onClick={() => setCurrent(s.sessionId)}
                style={{ padding: '6px 8px', borderRadius: 6, background: s.sessionId === currentId ? 'var(--mantine-color-default-hover)' : undefined }}
              >
                <Text size="sm" truncate>
                  {s.title || s.sessionId}
                </Text>
              </UnstyledButton>
            ))}
          </Stack>
        </ScrollArea>
      </AppShell.Navbar>

      <AppShell.Main>
        <Box style={{ height: 'calc(100dvh - 48px - 2 * var(--mantine-spacing-sm))', display: 'flex', flexDirection: 'column' }}>
          <Box style={{ flex: 1, minHeight: 0 }}>{props.children}</Box>
          {props.footer}
        </Box>
      </AppShell.Main>
    </AppShell>
  );
}