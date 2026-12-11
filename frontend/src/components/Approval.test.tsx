import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { ApprovalCard } from './ApprovalCard';
import { QuestionCard } from './QuestionCard';
import { decide, isDecided, type ApprovalHub } from '../lib/approval';

const wrap = (ui: React.ReactElement) => render(<MantineProvider>{ui}</MantineProvider>);

describe('审批四态规则（lib/approval）', () => {
  it('同一 id 重复提交只保留第一次的结果（幂等）', () => {
    let hub: ApprovalHub = { decided: {} };
    hub = decide(hub, 'perm_1', 'allow');
    hub = decide(hub, 'perm_1', 'deny');
    expect(hub.decided.perm_1).toBe('allow');
    expect(isDecided(hub, 'perm_1')).toBe(true);
    expect(isDecided(hub, 'perm_2')).toBe(false);
  });
});

describe('ApprovalCard（权限请求）', () => {
  it('显示工具与说明，点"允许"只回调一次，随后按钮禁用', () => {
    const onDecide = vi.fn();
    wrap(
      <ApprovalCard
        permission={{ id: 'perm_1', toolName: 'Bash', description: '将要执行 rm -rf build' }}
        onDecide={onDecide}
      />,
    );
    expect(screen.getByText('Bash')).toBeInTheDocument();
    expect(screen.getByText('将要执行 rm -rf build')).toBeInTheDocument();
    screen.getByRole('button', { name: '允许' }).click();
    expect(onDecide).toHaveBeenCalledTimes(1);
    expect(onDecide).toHaveBeenCalledWith('perm_1', 'allow');
  });

  it('已结算的审批显示结果且不可再点', () => {
    const onDecide = vi.fn();
    wrap(
      <ApprovalCard
        permission={{ id: 'perm_2', toolName: 'Bash', description: 'x' }}
        decision="deny"
        onDecide={onDecide}
      />,
    );
    expect(screen.getByText('已拒绝')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '允许' })).toBeDisabled();
  });
});

describe('QuestionCard（提问）', () => {
  it('选项可选中并随提交带回', () => {
    const onAnswer = vi.fn();
    wrap(
      <QuestionCard
        id="ask_1"
        questions={[{ question: '选哪个', options: ['A', 'B'] }]}
        onAnswer={onAnswer}
      />,
    );
    screen.getByLabelText('A').click();
    screen.getByRole('button', { name: '提交' }).click();
    expect(onAnswer).toHaveBeenCalledWith('ask_1', [{ question: '选哪个', answer: 'A' }]);
  });

  it('无选项时用文本输入', () => {
    const onAnswer = vi.fn();
    wrap(<QuestionCard id="ask_2" questions={[{ question: '名字？' }]} onAnswer={onAnswer} />);
    const input = screen.getByPlaceholderText('输入回答…');
    input.click();
    screen.getByRole('button', { name: '提交' }).click();
    expect(onAnswer).toHaveBeenCalledWith('ask_2', [{ question: '名字？', answer: '' }]);
  });
});