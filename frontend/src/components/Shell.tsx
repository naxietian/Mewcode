/**
 * 应用骨架：顶栏（品牌 + 连接状态）、左侧会话列表、主区时间线、底部输入区。
 * 组件只消费 store，不直接发请求——网络动作统一由 App 装配层注入。
 */
import { AppShell, Badge, Box, Button, Group, Menu, ScrollArea, Stack, Text, UnstyledButton } from '@mantine/core';
import { Fragment, useState, type ReactNode } from 'react';
import { useSessionStore } from '../stores/session';
import { SearchPanel, type SearchFn } from './SearchPanel';
import type { SearchHit, SearchMatch } from '../types/protocol';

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
  aside?: ReactNode;
  /** 终端面板（spec C1）：挂在主区底部，开关在顶栏。 */
  terminal?: ReactNode;
  terminalOpen?: boolean;
  onToggleTerminal?: () => void;
  onNewSession?: () => void;
  onExport?: () => void;
  /** 观察窗：隐藏会改状态的操作，右键会话可开只读观察窗。 */
  readOnly?: boolean;
  onObserve?: (sessionId: string) => void;
  /** 跨会话搜索命中：装配层负责切会话并跳到消息锚点。 */
  onOpenSearchHit?: (hit: SearchHit, match: SearchMatch) => void;
  /** 搜索请求注入（默认用 SearchPanel 内置的 api.search）。 */
  onSearch?: SearchFn;
}) {
  const sessions = useSessionStore((s) => s.sessions);
  const currentId = useSessionStore((s) => s.currentId);
  // 右键菜单：记录当前打开菜单的会话（spec D1「在新窗口打开」入口）。
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const setCurrent = useSessionStore((s) => s.setCurrent);

  return (
    <AppShell
      header={{ height: 48 }}
      navbar={{ width: 240, breakpoint: 'sm' }}
      aside={props.aside ? { width: 280, breakpoint: 'md' } : undefined}
      padding="sm"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Text fw={700}>mewcode</Text>
          <Group gap="xs">
            {props.readOnly === true && (
              <Badge color="gray" variant="light" data-testid="readonly-badge">
                只读观察
              </Badge>
            )}
            {props.onToggleTerminal && props.readOnly !== true && (
              <Button
                size="compact-xs"
                variant={props.terminalOpen ? 'light' : 'subtle'}
                data-testid="toggle-terminal"
                onClick={() => props.onToggleTerminal?.()}
              >
                终端
              </Button>
            )}
            {props.onExport && (
              <Button size="compact-xs" variant="subtle" data-testid="export-session" onClick={() => props.onExport?.()}>
                导出
              </Button>
            )}
            <Badge color={props.link === 'online' ? 'teal' : props.link === 'reconnecting' ? 'yellow' : 'gray'} variant="light">
              {statusLabel(props.link)}
            </Badge>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        {/* 左侧会话栏顶部：跨会话搜索（spec Task 9） */}
        {props.onOpenSearchHit && <SearchPanel onOpen={props.onOpenSearchHit} search={props.onSearch} />}
        <Text size="xs" c="dimmed" mb="xs">
          会话
        </Text>
        {props.readOnly !== true && (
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
        )}
        <ScrollArea>
          <Stack gap={2}>
            {sessions.length === 0 && (
              <Text size="sm" c="dimmed">
                还没有会话
              </Text>
            )}
            {sessions.map((s) => {
              const button = (
                <UnstyledButton
                  data-testid="session-item"
                  data-active={s.sessionId === currentId}
                  onClick={props.readOnly ? undefined : () => setCurrent(s.sessionId)}
                  style={{
                    padding: '6px 8px',
                    borderRadius: 6,
                    cursor: props.readOnly ? 'default' : 'pointer',
                    background: s.sessionId === currentId ? 'var(--mantine-color-default-hover)' : undefined,
                  }}
                >
                  <Text size="sm" truncate>
                    {s.title || '新会话'}
                  </Text>
                </UnstyledButton>
              );
              if (!props.onObserve) {
                return <Fragment key={s.sessionId}>{button}</Fragment>;
              }
              return (
                <Menu
                  key={s.sessionId}
                  opened={menuFor === s.sessionId}
                  onChange={(opened) => setMenuFor(opened ? s.sessionId : null)}
                  position="right-start"
                  offset={4}
                  withinPortal
                  shadow="md"
                  width={190}
                >
                  <Menu.ContextMenu>{button}</Menu.ContextMenu>
                  <Menu.Dropdown>
                    <Menu.Item
                      onClick={() => {
                        setMenuFor(null);
                        props.onObserve?.(s.sessionId);
                      }}
                    >
                      在新窗口打开（只读）
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              );
            })}
          </Stack>
        </ScrollArea>
      </AppShell.Navbar>

      <AppShell.Main>
        <Box style={{ height: 'calc(100dvh - 48px - 2 * var(--mantine-spacing-sm))', display: 'flex', flexDirection: 'column' }}>
          <Box style={{ flex: 1, minHeight: 0 }}>{props.children}</Box>
          {props.terminal && <Box mt="xs">{props.terminal}</Box>}
          {props.footer}
        </Box>
      </AppShell.Main>

      {props.aside && (
        <AppShell.Aside p="xs">
          {props.aside}
        </AppShell.Aside>
      )}
    </AppShell>
  );
}
