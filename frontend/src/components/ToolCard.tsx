import { Badge, Box, Code, Group, Paper, Text } from '@mantine/core';
import type { Block } from '../stores/reduce';
import { describeTool } from '../lib/toolSchema';

/** 工具卡（D6 schema 驱动）：工具名 + 参数摘要 + 结果；文件变更留给 DiffView（Task 10）。 */
export function ToolCard({ block }: { block: Block }) {
  const view = describeTool({ toolName: block.toolName, args: block.args, fileChange: block.fileChange });
  const status = block.isError ? '失败' : block.output !== undefined ? '完成' : '执行中';

  return (
    <Paper withBorder p="xs" radius="sm" data-testid="tool-card">
      <Group gap="xs" justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
          <Badge size="sm" variant="light">
            {view.toolName || '工具'}
          </Badge>
          <Text size="xs" c="dimmed" truncate style={{ fontFamily: 'var(--mantine-font-family-monospace)' }}>
            {view.detail}
          </Text>
        </Group>
        <Group gap="xs" wrap="nowrap">
          {typeof block.elapsed === 'number' && (
            <Text size="xs" c="dimmed">
              {block.elapsed}ms
            </Text>
          )}
          <Badge size="sm" color={block.isError ? 'red' : block.output !== undefined ? 'teal' : 'gray'}>
            {status}
          </Badge>
        </Group>
      </Group>

      {block.output !== undefined && (
        <Box mt="xs">
          <Text size="xs" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--mantine-font-family-monospace)' }}>
            {block.output}
          </Text>
        </Box>
      )}

      {view.file && (
        <Code block mt="xs" style={{ maxHeight: 120, overflow: 'auto', fontSize: 'var(--mantine-font-size-xs)' }}>
          {`- ${truncate(view.file.before)}\n+ ${truncate(view.file.after)}`}
        </Code>
      )}
    </Paper>
  );
}

function truncate(text: string, max = 400): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}