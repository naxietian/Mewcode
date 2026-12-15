import { useState } from 'react';
import { Box, Button, Group, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import type { Checkpoint } from '../types/protocol';

export type RewindMode = 'code_and_conversation' | 'conversation_only' | 'code_only';

const MODE_LABELS: Record<RewindMode, string> = {
  code_and_conversation: '恢复代码和对话',
  conversation_only: '只恢复对话',
  code_only: '只恢复代码',
};

const MODE_OPTIONS: { mode: RewindMode; hint: string }[] = [
  { mode: 'code_and_conversation', hint: '文件还原，对话截断' },
  { mode: 'conversation_only', hint: '文件保持现状' },
  { mode: 'code_only', hint: '对话保持现状' },
];

/** 选档后的二次确认说明：写清这一步到底动什么、不动什么。 */
function confirmHint(mode: RewindMode): string {
  switch (mode) {
    case 'code_and_conversation':
      return '文件将被还原，对话将被截断到此处。';
    case 'conversation_only':
      return '对话将被截断到此处，文件保持现状。';
    case 'code_only':
      return '文件将被还原，对话保持现状。';
  }
}

function formatTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function previewText(text: string): string {
  // 按码点切，避免把 emoji 的代理对切成半个字符
  const chars = Array.from(text);
  return chars.length > 40 ? `${chars.slice(0, 40).join('')}…` : text;
}

export interface CheckpointMarkerProps {
  checkpoint: Checkpoint;
  onRewind: (mode: RewindMode) => void;
  /** 观察窗/只读会话：标记可看不可点。 */
  disabled?: boolean;
}

/**
 * 时间线内联检查点：细线 + “检查点 {time} · 回滚到此”。
 *
 * 点开先选三档之一，再在确认区核对 userText 与影响范围，确认后才回调 onRewind；
 * 只读会话下触发按钮 aria-disabled 且不展开。
 */
export function CheckpointMarker({ checkpoint, onRewind, disabled = false }: CheckpointMarkerProps) {
  const [opened, setOpened] = useState(false);
  const [pending, setPending] = useState<RewindMode | null>(null);

  const close = () => {
    setOpened(false);
    setPending(null);
  };

  const open = () => {
    if (!disabled) setOpened(true);
  };

  const confirm = () => {
    if (!pending) return;
    const mode = pending;
    close();
    onRewind(mode);
  };

  const line = <Box aria-hidden style={{ flex: 1, height: 1, background: 'var(--mantine-color-default-border)' }} />;

  return (
    <Group gap="xs" wrap="nowrap" data-testid="checkpoint-marker">
      {line}
      <Popover
        opened={opened}
        onChange={(next) => (next ? setOpened(true) : close())}
        position="top"
        withArrow
        shadow="md"
        disabled={disabled}
      >
        <Popover.Target>
          <UnstyledButton
            type="button"
            aria-disabled={disabled || undefined}
            onClick={open}
            style={{ cursor: disabled ? 'not-allowed' : 'pointer', borderRadius: 4, padding: '2px 8px' }}
            data-testid="checkpoint-trigger"
          >
            <Text component="span" size="xs" c="dimmed">
              检查点 {formatTime(checkpoint.ts)} · 回滚到此
            </Text>
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown>
          {pending === null ? (
            <Stack gap={4} miw={230}>
              <Text size="xs" c="dimmed">
                选择回滚方式
              </Text>
              {MODE_OPTIONS.map((option) => (
                <Button
                  key={option.mode}
                  variant="subtle"
                  size="xs"
                  justify="space-between"
                  fullWidth
                  onClick={() => setPending(option.mode)}
                >
                  <Text component="span" size="xs">
                    {MODE_LABELS[option.mode]}
                  </Text>
                  <Text component="span" size="xs" c="dimmed">
                    {option.hint}
                  </Text>
                </Button>
              ))}
              <Button variant="default" size="xs" onClick={close}>
                取消
              </Button>
            </Stack>
          ) : (
            <Stack gap={6} miw={250} data-testid="checkpoint-confirm">
              <Text size="sm" fw={500}>
                确认回滚（{MODE_LABELS[pending]}）？
              </Text>
              {checkpoint.userText.trim() !== '' && (
                <Text size="xs" c="dimmed">
                  「{previewText(checkpoint.userText)}」
                </Text>
              )}
              <Text size="xs" c="dimmed">
                {confirmHint(pending)}
              </Text>
              <Group gap="xs" justify="flex-end">
                <Button variant="default" size="xs" onClick={() => setPending(null)}>
                  返回
                </Button>
                <Button color="red" size="xs" onClick={confirm}>
                  确认
                </Button>
              </Group>
            </Stack>
          )}
        </Popover.Dropdown>
      </Popover>
      {line}
    </Group>
  );
}
