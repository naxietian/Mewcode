import { Container, Stack, Text, Title } from '@mantine/core';

/** 阶段 1 的壳：Task 6 之前先给一个能构建、能打开的占位页。 */
export function App() {
  return (
    <Container size="md" py="xl">
      <Stack gap="xs">
        <Title order={1}>mewcode</Title>
        <Text c="dimmed" size="sm">
          Web 前端正在搭建（阶段 1）。
        </Text>
      </Stack>
    </Container>
  );
}