import { MantineProvider } from '@mantine/core';
import { Shell } from './components/Shell';
import { theme } from './theme';

export default function App() {
  return (
    <MantineProvider theme={theme} defaultColorScheme="dark">
      <Shell link="offline">
        <div />
      </Shell>
    </MantineProvider>
  );
}