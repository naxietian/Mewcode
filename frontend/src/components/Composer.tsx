import { useState } from 'react';
import { Box, Button, Group, Paper, Text, Textarea } from '@mantine/core';
import type { CommandInfo } from '../stores/ui';

/** 输入区：Enter 发送、Shift+Enter 换行；以 / 开头时按前缀提示命令；流式时可停止。 */
export function Composer(props: {
  /** 返回 false 表示没发出去：输入框恢复原文，避免草稿被吞。 */
  onSend: (text: string) => boolean | void | Promise<boolean | void>;
  onStop?: () => void;
  streaming?: boolean;
  commands?: CommandInfo[];
  /** true = 暂时不能发送（如未连接），但输入框仍可打字。 */
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const canSend = text.trim().length > 0 && !props.disabled;
  const hints =
    text.startsWith('/') && props.commands
      ? props.commands.filter((c) => c.name.startsWith(text.split(/\s/)[0] ?? ''))
      : [];

  async function send() {
    if (!canSend) return;
    const draft = text;
    setText('');
    const accepted = await props.onSend(draft);
    // 发送失败（409 忙/网络错误）时把草稿放回输入框；期间用户已打新内容就不覆盖
    if (accepted === false) {
      setText((current) => (current.length > 0 ? current : draft));
    }
  }

  return (
    <Box mt="xs">
      {hints.length > 0 && (
        <Paper withBorder p="xs" mb={4} radius="sm">
          {hints.map((c) => (
            <Group key={c.name} gap="xs" wrap="nowrap">
              <Text size="xs" ff="monospace">
                {c.name}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {c.description}
              </Text>
            </Group>
          ))}
        </Paper>
      )}
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <Textarea
          data-testid="composer-input"
          style={{ flex: 1 }}
          autosize
          minRows={1}
          maxRows={6}
          placeholder={props.disabled ? '未连接，恢复后可发送…' : '给 mewcode 说点什么…'}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <Button disabled={!canSend} onClick={send}>
          发送
        </Button>
        {props.streaming && (
          <Button color="red" variant="light" onClick={() => props.onStop?.()}>
            停止
          </Button>
        )}
      </Group>
    </Box>
  );
}
