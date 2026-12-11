import { Alert } from '@mantine/core';

export function Banner({ text, color = 'yellow' }: { text: string | null; color?: string }) {
  if (!text) return null;
  return (
    <Alert color={color} variant="light" py={4} mb="xs">
      {text}
    </Alert>
  );
}