import { Group, Text } from '@mantine/core';
import type { Usage } from '../stores/ui';

/** 底部状态栏：会话、块数、真实用量（来自 usage 事件，不是估算）。 */
export function StatusBar(props: {
  sessionId: string | null;
  blocks: number;
  usage: Usage | null;
}) {
  const session = props.sessionId ? props.sessionId.slice(0, 8) : '无会话';
  return (
    <Group gap="md" px="xs" py={2} justify="space-between" data-testid="status-bar">
      <Text size="xs" c="dimmed">
        会话 {session} · {props.blocks} 块
      </Text>
      <Text size="xs" c="dimmed" data-testid="usage">
        {props.usage ? `↑ ${props.usage.input} ↓ ${props.usage.output} tokens` : '用量 —'}
      </Text>
    </Group>
  );
}