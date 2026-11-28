import react from '@vitejs/plugin-react';
import { build as bundle } from 'esbuild';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const soundFontProcessor = resolve('src/adapters/soundfont/processor.ts');

async function bundleSoundFontProcessor(): Promise<string> {
  const result = await bundle({
    entryPoints: [soundFontProcessor],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
  });
  const output = result.outputFiles[0];
  if (output === undefined)
    throw new Error('SoundFont worklet bundle is empty.');
  return output.text;
}

function soundFontWorkletPlugin(): Plugin {
  return {
    name: 'soundfont-worklet',
    configureServer(server) {
      server.middlewares.use(
        '/soundfont-processor.js',
        (_request, response) => {
          void bundleSoundFontProcessor()
            .then((source) => {
              response.setHeader('Content-Type', 'text/javascript');
              response.end(source);
            })
            .catch(() => {
              response.statusCode = 500;
              response.setHeader('Content-Type', 'text/plain');
              response.end('SoundFont worklet bundle failed.');
            });
        },
      );
    },
    async generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'soundfont-processor.js',
        source: await bundleSoundFontProcessor(),
      });
    },
  };
}

export default defineConfig({
  // GitHub Pages はリポジトリ名のサブパスから配信するので、配信先に依存しない相対パスで出力する。
  base: './',
  plugins: [react(), soundFontWorkletPlugin()],
  test: {
    environment: 'node',
    include: ['tests/contracts/**/*.test.ts', 'tests/properties/**/*.test.ts'],
  },
});
