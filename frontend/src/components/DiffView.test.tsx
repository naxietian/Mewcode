import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { DiffView } from './DiffView';
import type { FileChangePayload } from '../types/protocol';

const file: FileChangePayload = {
  path: 'src/A.java',
  kind: 'modify',
  before: 'class A {\n  int x = 1;\n}',
  after: 'class A {\n  int x = 2;\n}',
  toolId: 't1',
};

describe('DiffView（文件变更）', () => {
  it('显示路径与变更类型', () => {
    render(
      <MantineProvider>
        <DiffView file={file} />
      </MantineProvider>,
    );
    expect(screen.getByText('src/A.java')).toBeInTheDocument();
    expect(screen.getByText('修改')).toBeInTheDocument();
  });

  it('jsdom 无布局时回退为纯文本 diff，不白屏', () => {
    render(
      <MantineProvider>
        <DiffView file={{ ...file, after: 'new-branch-only' }} />
      </MantineProvider>,
    );
    expect(screen.getByTestId('diff-fallback')).toBeInTheDocument();
  });
});