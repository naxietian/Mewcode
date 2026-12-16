import { Group, Progress, Text } from '@mantine/core';
import type { ContextUsage, Usage } from '../stores/ui';

/**
 * 用量缩写：≥1e6 用 M，≥1e3 用 k，保留一位小数；小数量原样。
 * 四舍五入后到 1000k 的边界也归入 M（999_960 → 1.0M），避免出现 1000.0k。
 */
export function fmt(n: number): string {
  if (Math.round(n / 1_000) >= 1_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

type PressureLevel = 'ok' | 'warning' | 'error';

const PRESSURE_COLOR: Record<PressureLevel, string> = {
  ok: 'teal',
  warning: 'yellow',
  error: 'red',
};

/** 上下文压力分级：<80% 正常，80–95% 警告，≥95% 危急。 */
function pressureLevel(ratio: number): PressureLevel {
  if (ratio >= 0.95) return 'error';
  if (ratio >= 0.8) return 'warning';
  return 'ok';
}

/**
 * 底部状态栏：会话、块数、本轮/累计用量与上下文压力条。
 * usage 是每个 run 的累计快照（「本轮」）；totals 是服务端权威累计。
 */
export function StatusBar(props: {
  sessionId: string | null;
  blocks: number;
  usage: Usage | null;
  totals?: Usage;
  context?: ContextUsage | null;
}) {
  const session = props.sessionId ? props.sessionId.slice(0, 8) : '无会话';
  const totals = props.totals ?? { input: 0, output: 0 };
  const context = props.context;
  // spec：used 或 window 为 0/缺失都不渲染压力条（没有可展示的占用）
  const hasContext = context != null && context.window > 0 && context.used > 0;
  const ratio = hasContext ? context.used / context.window : 0;
  const level = pressureLevel(ratio);
  const percent = hasContext ? Math.min(100, Math.max(0, ratio * 100)) : 0;

  return (
    <Group gap="md" px="xs" py={2} justify="space-between" data-testid="status-bar">
      <Text size="xs" c="dimmed">
        会话 {session} · {props.blocks} 块
      </Text>
      <Group gap="md" align="center">
        <Text size="xs" c="dimmed" data-testid="usage">
          {props.usage ? `本轮 ↑${props.usage.input} ↓${props.usage.output}` : '本轮 —'}
        </Text>
        <Text size="xs" c="dimmed" data-testid="usage-totals">
          累计 ↑{fmt(totals.input)} ↓{fmt(totals.output)}
        </Text>
        {hasContext ? (
          <Group gap={4} align="center" wrap="nowrap">
            <Progress
              data-testid="context-bar"
              data-level={level}
              value={percent}
              color={PRESSURE_COLOR[level]}
              size="sm"
              w={80}
              aria-label="上下文占用"
            />
            {/* 窗口动辄 128k/1M，小对话的条只有一两个像素：给百分比数字，读数才可见。
                低于 10% 保留一位小数，避免小对话长期显示 0% 看不出增长。 */}
            <Text size="xs" c="dimmed" data-testid="context-percent">
              {percent < 10 ? percent.toFixed(1) : Math.round(percent)}%
            </Text>
          </Group>
        ) : null}
      </Group>
    </Group>
  );
}
