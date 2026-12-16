import { useEffect, useRef, useState } from 'react';
import { Box, Paper, ScrollArea, Stack, Text } from '@mantine/core';
import type { Block } from '../stores/reduce';
import type { Decision } from '../lib/approval';
import type { Checkpoint } from '../types/protocol';
import { Markdown } from './Markdown';
import { ToolCard } from './ToolCard';
import { ApprovalCard } from './ApprovalCard';
import { QuestionCard, type Answer } from './QuestionCard';
import { CheckpointMarker } from './CheckpointMarker';

export interface TimelineProps {
  blocks: Block[];
  decisions?: Record<string, Decision>;
  onDecide?: (id: string, decision: Decision) => void;
  onAnswer?: (id: string, answers: Answer[]) => void;
  /** 检查点回滚：收到检查点与三档之一（默认 no-op）。 */
  onRewind?: (checkpoint: Checkpoint, mode: string) => void;
  /** 观察窗：审批/提问卡可看不可点。 */
  readOnly?: boolean;
  /** 本轮已发送、还没收到第一个思考/正文/工具事件：尾部显示「等待模型响应」占位。 */
  waiting?: boolean;
}

/** 时间线：块按到达顺序渲染；思考块默认折叠；滚动自动跟随到底部。 */
export function Timeline({
  blocks,
  decisions = {},
  onDecide = () => undefined,
  onAnswer = () => undefined,
  onRewind = () => undefined,
  readOnly = false,
  waiting = false,
}: TimelineProps) {
  const viewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = viewport.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [blocks.length, waiting]);

  if (blocks.length === 0 && !waiting) {
    return (
      <Box h="100%" style={{ display: 'grid', placeItems: 'center' }}>
        <Text c="dimmed" size="sm">
          还没有消息，发一句话开始
        </Text>
      </Box>
    );
  }

  return (
    <ScrollArea h="100%" viewportRef={viewport} type="auto">
      <Stack gap="sm" p="xs">
        {blocks.map((b) => (
          <BlockView
            key={b.id}
            block={b}
            decisions={decisions}
            onDecide={onDecide}
            onAnswer={onAnswer}
            onRewind={onRewind}
            readOnly={readOnly}
          />
        ))}
        {waiting ? <WaitingHint /> : null}
      </Stack>
    </ScrollArea>
  );
}

/**
 * 「等待模型响应…」占位：发送到第一个思考/正文/工具事件之间可能静默几十秒
 * （服务商排队 / 大上下文首字慢），这段原先界面完全静止。带已等待秒数，
 * 让用户能区分"在等"和"卡死"。
 */
function WaitingHint() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <Text size="xs" c="dimmed" data-testid="waiting-hint" role="status">
      等待模型响应…{seconds > 0 ? ` 已 ${seconds}s` : ''}
    </Text>
  );
}

function BlockView(props: {
  block: Block;
  decisions: Record<string, Decision>;
  onDecide: (id: string, decision: Decision) => void;
  onAnswer: (id: string, answers: Answer[]) => void;
  onRewind: (checkpoint: Checkpoint, mode: string) => void;
  readOnly: boolean;
}) {
  const { block } = props;
  return (
    <Box
      // 搜索跳转按块序号定位 DOM：别依赖 ScrollArea 内部层级，认这个属性就行。
      data-record={typeof block.record === 'number' ? block.record : undefined}
      data-block-id={block.id}
    >
      {renderBlockView(props)}
    </Box>
  );
}

function renderBlockView(props: {
  block: Block;
  decisions: Record<string, Decision>;
  onDecide: (id: string, decision: Decision) => void;
  onAnswer: (id: string, answers: Answer[]) => void;
  onRewind: (checkpoint: Checkpoint, mode: string) => void;
  readOnly: boolean;
}) {
  const { block } = props;
  switch (block.kind) {
    case 'user':
      return (
        <Box style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Paper bg="var(--mantine-color-mew-9)" p="xs" radius="md" maw="80%">
            <Text size="sm" c="white" style={{ whiteSpace: 'pre-wrap' }}>
              {block.text}
            </Text>
          </Paper>
        </Box>
      );
    case 'assistant':
      return (
        <Box maw="100%">
          <Markdown text={block.text ?? ''} />
        </Box>
      );
    case 'thinking':
      return <ThinkingBlock text={block.text ?? ''} />;
    case 'tool':
      return <ToolCard block={block} />;
    case 'permission':
      return block.permission ? (
        <ApprovalCard
          permission={block.permission}
          decision={props.decisions[block.permission.id]}
          onDecide={props.onDecide}
          readOnly={props.readOnly}
        />
      ) : null;
    case 'question':
      return (
        <QuestionCard
          id={block.askId ?? ''}
          questions={block.questions ?? []}
          settled={block.askId ? props.decisions[block.askId] !== undefined : false}
          onAnswer={props.onAnswer}
          readOnly={props.readOnly}
        />
      );
    case 'checkpoint': {
      const checkpoint = block.checkpoint;
      if (!checkpoint) return null;
      return (
        <CheckpointMarker
          checkpoint={checkpoint}
          onRewind={(mode) => props.onRewind(checkpoint, mode)}
          disabled={props.readOnly}
        />
      );
    }
    case 'error':
      return (
        <Paper withBorder p="xs" radius="sm" style={{ borderColor: 'var(--mantine-color-red-7)' }}>
          <Text size="sm" style={{ color: 'light-dark(var(--mantine-color-red-8), var(--mantine-color-red-4))', whiteSpace: 'pre-wrap' }}>
            {block.text}
          </Text>
        </Paper>
      );
    case 'compact':
      return (
        <Text size="xs" c="dimmed" ta="center">
          {block.compact
            ? `上下文已压缩 · 保留 ${block.compact.keepCount} 条 · 摘要 ${block.compact.summaryChars} 字`
            : block.text}
        </Text>
      );
    case 'retry':
      return (
        <Text size="xs" ta="center" style={{ color: 'light-dark(var(--mantine-color-yellow-8), var(--mantine-color-yellow-4))' }}>
          {block.retry?.reason || '重试'}（{block.retry?.waitMs ?? 0}ms 后）
        </Text>
      );
    case 'system':
      return (
        <Text size="xs" c="dimmed">
          {block.text}
        </Text>
      );
    default:
      return null;
  }
}

function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Box>
      <Text
        size="xs"
        c="dimmed"
        role="button"
        aria-expanded={open}
        style={{ cursor: 'pointer', userSelect: 'none' }}
        onClick={() => setOpen((v) => !v)}
      >
        <span>思考</span> {open ? '▾' : '▸'}
      </Text>
      {open && (
        <Text size="xs" c="dimmed" style={{ whiteSpace: 'pre-wrap', borderLeft: '2px solid var(--mantine-color-default-border)', paddingLeft: 8 }}>
          {text}
        </Text>
      )}
    </Box>
  );
}
