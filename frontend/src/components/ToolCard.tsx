import { Badge, Box, Group, Paper, Text } from '@mantine/core';
import type { Block } from '../stores/reduce';
import { describeTool } from '../lib/toolSchema';
import { DiffView } from './DiffView';

/** 工具卡（D6 schema 驱动）：工具名 + 参数摘要 + 结果；文件变更留给 DiffView（Task 10）。 */
export function ToolCard({ block }: { block: Block }) {
  const view = describeTool({ toolName: block.toolName, args: block.args, fileChange: block.fileChange });
  // BashTool 故意不把非零退出码标成 isError（避免影响模型语义），前端按 "Exit code N" 判失败
  const exitFailed = /(^|\n)Exit code [1-9]\d*/.test(block.output ?? '');
  const failed = block.isError || exitFailed;
  const status = failed ? '失败' : block.output !== undefined ? '完成' : '执行中';
  // 执行中显示流式增量（outputStream），结束后显示终态（output）
  const shown = block.output ?? block.outputStream;

  return (
    <Paper withBorder p="xs" radius="sm" data-testid="tool-card" data-error={failed || undefined}>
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
          <Badge size="sm" color={failed ? 'red' : block.output !== undefined ? 'teal' : 'gray'}>
            {status}
          </Badge>
        </Group>
      </Group>

      {shown !== undefined && (
        <Box mt="xs">
          <Text
            size="xs"
            c={failed ? 'red.4' : undefined}
            style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--mantine-font-family-monospace)' }}
          >
            {shown}
          </Text>
        </Box>
      )}

      {view.file && (
        <Box mt="xs">
          <DiffView file={view.file} />
        </Box>
      )}
    </Paper>
  );
}