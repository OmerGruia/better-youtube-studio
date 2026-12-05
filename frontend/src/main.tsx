import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Theme } from '@astryxdesign/core/theme';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { useThemeMode } from './theme';
import { App } from './App';
import { GlassToaster } from '@/components/liquid-glass/glass-toast';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function Root() {
  const { mode, setMode } = useThemeMode();

  return (
    <QueryClientProvider client={queryClient}>
      <Theme theme={neutralTheme} mode={mode}>
        <LayerProvider>
          <App themeMode={mode} onChangeThemeMode={setMode} />
          <GlassToaster />
        </LayerProvider>
      </Theme>
    </QueryClientProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
