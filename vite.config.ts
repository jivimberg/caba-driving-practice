import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bankPath = fileURLToPath(new URL('./app/public/data/bank.json', import.meta.url));

// The app only ever ships the bank written by scripts/verify.ts.
function bankGuard(): Plugin {
  return {
    name: 'bank-guard',
    apply: 'build',
    buildStart() {
      if (!existsSync(bankPath)) {
        this.error('app/public/data/bank.json is missing. Run `npm run verify` (the build only ships verify output).');
      }
      const bank = JSON.parse(readFileSync(bankPath, 'utf8')) as { producer?: string; fixture?: boolean; questions?: unknown[] };
      if (bank.producer !== 'scripts/verify') {
        this.error('app/public/data/bank.json was not produced by scripts/verify.');
      }
      if (!Array.isArray(bank.questions) || bank.questions.length === 0) {
        this.error('app/public/data/bank.json has zero approved questions.');
      }
      if (bank.fixture && process.env.ALLOW_FIXTURE_BUILD !== '1') {
        this.error('app/public/data/bank.json is the test fixture. Run `npm run build` to verify real content.');
      }
    },
  };
}

export default defineConfig({
  root: 'app',
  base: process.env.BASE_PATH ?? '/',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  plugins: [
    bankGuard(),
    preact(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'Práctica examen de manejo CABA',
        short_name: 'Examen CABA',
        description: 'Práctica offline para el examen teórico de licencia de conducir (auto) de CABA',
        lang: 'es-AR',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0f172a',
        theme_color: '#0f172a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,json,png,jpg,jpeg,webp,gif,svg,ico,txt,webmanifest}'],
        maximumFileSizeToCacheInBytes: 30 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
