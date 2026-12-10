import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Box, Text } from '@mantine/core';

interface State {
  error: Error | null;
}

/**
 * 渲染兜底：任何组件抛错都显示原因和堆栈，而不是整页黑屏。
 * 之前"断网重连后输入黑屏"就是没有兜底，用户只能看到空白页。
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[mewcode] render error', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <Box p="md" data-testid="error-boundary">
          <Text fw={700} mb="xs" style={{ color: 'light-dark(var(--mantine-color-red-8), var(--mantine-color-red-4))' }}>
            界面出错了（已拦截，不会黑屏）
          </Text>
          <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
            {this.state.error.message}
          </Text>
          <Text size="xs" c="dimmed" mt="xs" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--mantine-font-family-monospace)' }}>
            {(this.state.error.stack ?? '').split('\n').slice(0, 8).join('\n')}
          </Text>
        </Box>
      );
    }
    return this.props.children;
  }
}