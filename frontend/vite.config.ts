import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';

const COMPRESSIBLE_EXTS = new Set(['.js', '.css', '.svg', '.json', '.webmanifest', '.html']);

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function precompressAndStampSw(): Plugin {
  let outDir = 'dist';
  return {
    name: 'bys-precompress-and-stamp-sw',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle(error?: Error) {
      if (error || !existsSync(outDir)) return;
      const files = walkFiles(outDir);

      // Stamp deterministic build ID into dist/sw.js so stale ASSET_CACHE is evicted on deploy
      const swPath = join(outDir, 'sw.js');
      if (existsSync(swPath)) {
        const manifestSeed = files
          .map((f) => relative(outDir, f))
          .filter((rel) => rel.startsWith('assets/') && !rel.endsWith('.br') && !rel.endsWith('.gz'))
          .sort()
          .join('|');
        const buildId = createHash('sha256').update(manifestSeed).digest('hex').slice(0, 12);
        const swSrc = readFileSync(swPath, 'utf-8').replace(/__BYS_BUILD_ID__/g, buildId);
        writeFileSync(swPath, swSrc, 'utf-8');
      }

      for (const filePath of files) {
        if (!COMPRESSIBLE_EXTS.has(extname(filePath))) continue;
        const raw = readFileSync(filePath);
        if (raw.length < 512) continue;
        const br = brotliCompressSync(raw, {
          params: {
            [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
            [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
          },
        });
        if (br.length < raw.length) {
          writeFileSync(`${filePath}.br`, br);
        }
        const gz = gzipSync(raw, { level: 9 });
        if (gz.length < raw.length) {
          writeFileSync(`${filePath}.gz`, gz);
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), precompressAndStampSw()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8420',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'react';
          }
          if (id.includes('@tanstack/react-query')) {
            return 'query';
          }
          return undefined;
        },
      },
    },
  },
});
