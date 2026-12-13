/**
 * 待办面板（spec B4：只读）。用户不能在这里改状态，避免与模型认知不一致；
 * 唯一动作是"让 AI 更新"——把焦点带回输入框，由用户自己告诉模型改什么。
 */
import { Badge, Button, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { useSessionStore } from '../stores/session';
import type { TodoItem } from '../types/protocol';

const STATUS_META: Record<TodoItem['status'], { glyph: string; color: string; label: string }> = {
  completed: { glyph: '✓', color: 'teal', label: '已完成' },
  in_progress: { glyph: '▶', color: 'blue', label: '进行中' },
  pending: { glyph: '○', color: 'gray', label: '待办' },
};

export function TodoPanel(props: { onRequestUpdate?: () => void }) {
  const todos = useSessionStore((s) => s.todos);
  if (todos.length === 0) return null;

  const done = todos.filter((t) => t.status === 'completed').length;
  return (
    <Stack gap="xs" data-testid="todo-panel">
      <Group justify="space-between">
        <Text size="xs" c="dimmed">
          待办
        </Text>
        <Badge size="sm" variant="light" data-testid="todo-count">
          {done}/{todos.length}
        </Badge>
      </Group>
      {todos.map((item) => {
        const meta = STATUS_META[item.status];
        return (
          <Group key={item.id || item.content} gap="xs" wrap="nowrap" data-testid="todo-item" data-status={item.status}>
            <ThemeIcon size="sm" variant="light" color={meta.color} aria-label={meta.label}>
              {meta.glyph}
            </ThemeIcon>
            <Text
              size="sm"
              c={item.status === 'completed' ? 'dimmed' : undefined}
              style={{ textDecoration: item.status === 'completed' ? 'line-through' : undefined }}
            >
              {item.content}
            </Text>
          </Group>
        );
      })}
      <Button size="compact-xs" variant="subtle" data-testid="todo-request-update" onClick={() => props.onRequestUpdate?.()}>
        让 AI 更新
      </Button>
    </Stack>
  );
}
