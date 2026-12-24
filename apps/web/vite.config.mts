/// <reference types='vitest' />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { securityDe, securityEn, securitySv } from './src/app/security-i18n';

const openClockworkPackage = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, '../../package.json'), 'utf8'),
) as { version?: unknown };

if (
  typeof openClockworkPackage.version !== 'string' ||
  openClockworkPackage.version.length === 0
) {
  throw new Error('The root package.json must contain a version');
}

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/web',
  define: {
    'import.meta.env.VITE_OPEN_CLOCKWORK_VERSION': JSON.stringify(
      openClockworkPackage.version,
    ),
  },
  server: {
    port: 4200,
    host: 'localhost',
    headers: {
      'Permissions-Policy': 'camera=(self), geolocation=(self)',
    },
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  preview: {
    port: 4200,
    host: 'localhost',
    headers: {
      'Permissions-Policy': 'camera=(self), geolocation=(self)',
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Serve both manifests at runtime. A generated manifest would be
      // automatically precached even when excluded by workbox.globIgnores.
      manifest: false,
      workbox: {
        globIgnores: [
          '**/runtime-config.js',
          '**/runtime-security.json',
          '**/kiosk.html',
          '**/*.webmanifest',
          // Installers can use any of these without running React. They
          // belong to the installation, not the version of the app shell.
          '**/apple-touch-icon*.png',
          '**/favicon.ico',
          '**/icon.svg',
          '**/pwa-*.png',
        ],
        // Kiosk challenges and scans are intentionally network-only. A stale
        // service-worker response must never resurrect an expired QR code.
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/socket\.io\//,
          /^\/kiosk(?:\/|$|\?)/,
        ],
        runtimeCaching: [
          {
            urlPattern: /\/runtime-security\.json(?:\?|$)/,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/api\/(?:auth|attachments|terminals)\//,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/api\/(?:auth|terminals)\//,
            handler: 'NetworkOnly',
            method: 'POST',
          },
          {
            urlPattern: /\/api\/terminals\/kiosk(?:\?|$)/,
            handler: 'NetworkOnly',
          },
          {
            urlPattern:
              /\/api\/terminals\/(?:pair|scan|kiosk\/(?:challenge|identify|book))(?:\?|$)/,
            handler: 'NetworkOnly',
            method: 'POST',
          },
          {
            urlPattern: /\/kiosk(?:\?|$)/,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
    {
      name: 'openclockwork-kiosk-manifest',
      generateBundle: {
        order: 'post',
        handler(_options, bundle) {
          const indexHtml = bundle['index.html'];
          if (
            indexHtml?.type !== 'asset' ||
            typeof indexHtml.source !== 'string'
          ) {
            throw new Error('Vite did not emit the expected index.html entry');
          }
          const employeeManifest =
            'rel="manifest" href="/manifest.webmanifest"';
          if (!indexHtml.source.includes(employeeManifest)) {
            throw new Error('Employee manifest tag is missing from index.html');
          }
          // A pre-profile shell cannot load React's current translation catalogue.
          const notices = { de: securityDe, en: securityEn, sv: securitySv };
          this.emitFile({
            type: 'asset',
            fileName: 'shell-update.json',
            source: JSON.stringify(
              Object.fromEntries(
                Object.entries(notices).map(([lang, strings]) => [
                  lang,
                  [
                    strings['security.oldShell'],
                    strings['security.reloadShell'],
                  ],
                ]),
              ),
            ),
          });
          const kioskHead = [
            '<meta name="robots" content="noindex,nofollow,noarchive">',
            '<meta name="apple-mobile-web-app-title" content="Clockwork Terminal">',
          ].join('');
          const kioskHtml = indexHtml.source
            .replace(
              '<title>OpenClockwork</title>',
              '<title>OpenClockwork Terminal</title>',
            )
            .replace('content="#0f172a"', 'content="#020617"')
            .replace(
              employeeManifest,
              'rel="manifest" href="/kiosk.webmanifest"',
            )
            .replace('</head>', `${kioskHead}</head>`);
          this.emitFile({
            type: 'asset',
            fileName: 'kiosk.html',
            source: kioskHtml,
          });
        },
      },
    },
  ],
  // Uncomment this if you are using workers.
  // worker: {
  //  plugins: [],
  // },
  build: {
    outDir: './dist',
    emptyOutDir: true,
    reportCompressedSize: true,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
  test: {
    name: 'web',
    watch: false,
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
    },
  },
}));
