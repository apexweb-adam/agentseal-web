import { defineConfig, type Plugin } from 'vite';

/** Vite's dev server needs inline styles, so the policy goes in at build time only. */
const policy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta', injectTo: 'head-prepend',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: ["default-src 'none'", "script-src 'self'", "worker-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self'", "connect-src 'self' https:", "base-uri 'none'", "form-action 'none'", "require-trusted-types-for 'script'", 'trusted-types agentseal'].join('; '),
    },
  }],
};

export default defineConfig({
  base: './',
  plugins: [policy],
  build: { target: 'es2023', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
