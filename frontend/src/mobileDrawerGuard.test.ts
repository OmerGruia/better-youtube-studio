/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

const componentSources = import.meta.glob<string>('./components/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
});

async function readLocalText(relativePath: string): Promise<string> {
  const fsModuleName = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsModuleName)) as {
    readFileSync: (path: URL, encoding: 'utf8') => string;
  };
  return fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

describe('Mobile Drawer, Popup & iOS Safe-Area Guard', () => {
  it('every component rendering a Drawer provides a mobile bottom-sheet fallback', () => {
    const drawerEntries = Object.entries(componentSources).filter(
      ([, src]) => /from\s+['"][^'"]*\/ui(?:\/overlays)?['"]/.test(src) && src.includes('<Drawer'),
    );

    expect(drawerEntries.length).toBeGreaterThan(0);

    for (const [filePath, src] of drawerEntries) {
      expect(src, `${filePath} must check useIsMobile() before rendering <Drawer>`).toContain(
        'useIsMobile',
      );
      expect(
        src,
        `${filePath} must render a .bys-bottom-sheet fallback on mobile to avoid iOS Dynamic Island overlap`,
      ).toContain('bys-bottom-sheet');
    }
  });

  it('index.css enforces iOS safe-area insets for mobile drawers, bottom sheets, and popups', async () => {
    const indexCss = await readLocalText('./index.css');
    const studioUiCss = await readLocalText('./styles/studio-ui.css');

    expect(indexCss).toMatch(
      /--bys-drawer-padding-block-start:\s*calc\([^)]*env\(safe-area-inset-top\)/,
    );
    expect(indexCss).toMatch(
      /--bys-drawer-padding-block-end:\s*calc\([^)]*env\(safe-area-inset-bottom\)/,
    );
    expect(studioUiCss).toContain('var(--bys-drawer-padding-block-start');
    expect(studioUiCss).toContain('var(--bys-drawer-padding-block-end');
    expect(indexCss).toMatch(
      /\.bys-bottom-sheet\s*\{[\s\S]*?max-height:\s*92dvh;[\s\S]*?padding-bottom:\s*env\(safe-area-inset-bottom\);/,
    );
    expect(indexCss).toMatch(
      /\.bys-popup-backdrop\s*\{[\s\S]*?env\(safe-area-inset-top\)[\s\S]*?env\(safe-area-inset-bottom\)/,
    );
    expect(indexCss).toMatch(
      /\.bys-popup-dialog\s*\{[\s\S]*?env\(safe-area-inset-top\)[\s\S]*?env\(safe-area-inset-bottom\)/,
    );
    expect(indexCss).toMatch(
      /\.bys-mobile-topbar\s*\{[\s\S]*?env\(safe-area-inset-top\)/,
    );
    expect(indexCss).toMatch(
      /\.bys-mobile-dock\s*\{[\s\S]*?left:\s*max\([^)]*env\(safe-area-inset-left\)\)[\s\S]*?right:\s*max\([^)]*env\(safe-area-inset-right\)\)[\s\S]*?bottom:\s*calc\([^)]*env\(safe-area-inset-bottom\)\)/,
    );
  });

  it('index.css disables transitions and animations for glass, dock, and search under prefers-reduced-motion', async () => {
    const indexCss = await readLocalText('./index.css');
    const reducedMotionMatch = indexCss.match(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/,
    );
    expect(reducedMotionMatch).not.toBeNull();
    const reducedBlock = reducedMotionMatch?.[1] ?? '';

    expect(reducedBlock).toContain('.bys-mobile-dock');
    expect(reducedBlock).toContain('.bys-mobile-sync-fab');
    expect(reducedBlock).toContain('.bys-glass-trigger');
    expect(reducedBlock).toContain('.bys-glass-menu');
    expect(reducedBlock).toContain('.bys-search-wrap');
    expect(reducedBlock).toContain('.bys-search-trigger');
    expect(reducedBlock).toContain('.bys-search-close-btn');
    expect(reducedBlock).toContain('.bys-quick-search-panel');
  });
});
