import { useEffect, useRef, useState } from 'react';
import { Badge, Box, Code, Group, Paper, Text } from '@mantine/core';
import { MergeView } from '@codemirror/merge';
import type { FileChangePayload } from '../types/protocol';

const KIND_LABEL: Record<string, string> = { create: '新增', modify: '修改', delete: '删除' };

const canUseCodeMirror = typeof navigator !== 'undefined' && !/jsdom/i.test(navigator.userAgent);

/**
 * 文件变更 Diff（D7）：浏览器里用 @codemirror/merge 双栏只读；
 * jsdom（无布局引擎）与 CM 初始化失败时回退纯文本 diff，保证测试与降级都不白屏。
 */
export function DiffView({ file }: { file: FileChangePayload }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(!canUseCodeMirror);

  useEffect(() => {
    if (!canUseCodeMirror || !host.current) return;
    let view: MergeView | undefined;
    try {
      view = new MergeView({
        a: { doc: file.before },
        b: { doc: file.after },
        parent: host.current,
        highlightChanges: true,
        gutter: true,
      });
    } catch {
      setFailed(true);
    }
    return () => view?.destroy();
  }, [file.before, file.after]);

  return (
    <Paper withBorder p="xs" radius="sm" data-testid="diff-view">
      <Group gap="xs" mb={failed ? 'xs' : 0}>
        <Badge size="sm" variant="light" color={file.kind === 'delete' ? 'red' : file.kind === 'create' ? 'teal' : 'blue'}>
          {KIND_LABEL[file.kind] ?? file.kind}
        </Badge>
        <Text size="xs" style={{ fontFamily: 'var(--mantine-font-family-monospace)' }}>
          {file.path}
        </Text>
      </Group>

      {failed ? (
        <Box data-testid="diff-fallback" mt="xs">
          <Code block style={{ maxHeight: 200, overflow: 'auto', fontSize: 'var(--mantine-font-size-xs)' }}>
            {file.before
              .split('\n')
              .map((l) => `- ${l}`)
              .join('\n')}
            {'\n'}
            {file.after
              .split('\n')
              .map((l) => `+ ${l}`)
              .join('\n')}
          </Code>
        </Box>
      ) : (
        <Box ref={host} mt="xs" style={{ maxHeight: 320, overflow: 'auto' }} />
      )}
    </Paper>
  );
}