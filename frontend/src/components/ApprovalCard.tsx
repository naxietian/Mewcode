import { Badge, Button, Group, Paper, Text } from '@mantine/core';
import type { Decision } from '../lib/approval';

/** 权限请求卡：允许/拒绝；有结论后按钮禁用并显示结果（幂等由调用方与后端共同保证）。 */
export function ApprovalCard(props: {
  permission: { id: string; toolName: string; description: string };
  decision?: Decision;
  onDecide: (id: string, decision: Decision) => void;
  /** 观察窗：卡片可看不可点。 */
  readOnly?: boolean;
}) {
  const settled = props.decision !== undefined;
  const locked = settled || props.readOnly === true;
  const settledLabel =
    props.decision === 'allow' ? '已允许' : props.decision === 'deny' ? '已拒绝' : props.decision === 'settled' ? '已处理' : '';

  return (
    <Paper withBorder p="sm" radius="sm" data-testid="approval-card">
      <Group gap="xs" mb="xs">
        <Badge color="orange" variant="light">
          {props.permission.toolName}
        </Badge>
        <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
          {props.permission.description}
        </Text>
      </Group>
      <Group gap="xs">
        <Button size="xs" color="teal" disabled={locked} onClick={() => props.onDecide(props.permission.id, 'allow')}>
          允许
        </Button>
        <Button size="xs" color="red" variant="light" disabled={locked} onClick={() => props.onDecide(props.permission.id, 'deny')}>
          拒绝
        </Button>
        {settledLabel && (
          <Text size="xs" c={props.decision === 'allow' ? 'teal.4' : props.decision === 'settled' ? 'dimmed' : 'red.4'}>
            {settledLabel}
          </Text>
        )}
        {props.readOnly === true && (
          <Text size="xs" c="dimmed">
            观察窗只读
          </Text>
        )}
      </Group>
    </Paper>
  );
}
