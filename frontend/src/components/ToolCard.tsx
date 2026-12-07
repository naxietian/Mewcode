import { Badge, Box, Group, Paper, Text } from '@mantine/core';
import type { Block } from '../stores/reduce';

/** 工具卡基础版（Task 9 再补 schema 参数表与文件变更/Diff）。 */
export function ToolCard({ block }: { block: Block }) {
  const status = block.isError ? '失败' : block.output !== undefined ? '完成' : '执行中';
  return (
    <Paper withBorder p="xs" radius="sm" data-testid="tool-card">
      <Group gap="xs" justify="space-between">
        <Group gap="xs">
          <Badge size="sm" variant="light">
            {block.toolName || '工具'}
          </Badge>
          {block.fileChange && (
            <Text size="xs" c="dimmed">
              {block.fileChange.kind} {block.fileChange.path}
            </Text>
          )}
        </Group>
        <Group gap="xs">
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
    </Paper>
  );
}