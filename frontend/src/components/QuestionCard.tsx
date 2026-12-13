import { useState } from 'react';
import { Button, Group, Paper, Radio, Stack, Text, TextInput } from '@mantine/core';

export interface Question {
  question: string;
  options?: string[];
}

export interface Answer {
  question: string;
  answer: string;
}

/** 提问卡：每题单选（有 options）或文本输入（无 options）；整组提交，不部分提交。 */
export function QuestionCard(props: {
  id: string;
  questions: Question[];
  settled?: boolean;
  onAnswer: (id: string, answers: Answer[]) => void;
  /** 观察窗：可看不可答。 */
  readOnly?: boolean;
}) {
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const set = (i: number, v: string) => setAnswers((a) => ({ ...a, [i]: v }));

  return (
    <Paper withBorder p="sm" radius="sm" data-testid="question-card">
      <Stack gap="sm">
        {props.questions.map((q, i) => (
          <div key={i}>
            <Text size="sm" mb={4}>
              {q.question}
            </Text>
            {q.options && q.options.length > 0 ? (
              <Radio.Group value={answers[i] ?? null} onChange={(v) => set(i, v)}>
                <Group gap="md">
                  {q.options.map((opt) => (
                    <Radio key={opt} value={opt} label={opt} disabled={props.settled || props.readOnly === true} />
                  ))}
                </Group>
              </Radio.Group>
            ) : (
              <TextInput
                placeholder="输入回答…"
                value={answers[i] ?? ''}
                disabled={props.settled || props.readOnly === true}
                onChange={(e) => set(i, e.currentTarget.value)}
              />
            )}
          </div>
        ))}
        <Group>
          <Button
            size="xs"
            disabled={props.settled || props.readOnly === true}
            onClick={() => props.onAnswer(props.id, props.questions.map((q, i) => ({ question: q.question, answer: answers[i] ?? '' })))}
          >
            提交
          </Button>
          {props.settled && (
            <Text size="xs" style={{ color: 'light-dark(var(--mantine-color-teal-8), var(--mantine-color-teal-4))' }}>
              已提交
            </Text>
          )}
          {props.readOnly === true && (
            <Text size="xs" c="dimmed">
              观察窗只读
            </Text>
          )}
        </Group>
      </Stack>
    </Paper>
  );
}
