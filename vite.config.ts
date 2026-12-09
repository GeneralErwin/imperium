import { defineConfig } from 'vite';

// The app is a plain static bundle so the same build can run in a browser
// today and inside a thin desktop shell later without changes.
// GitHub Pages serves the project from /imperium/, the dev server from the root.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/imperium/' : '/',
  server: { host: '127.0.0.1', port: 5173 },
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200
  }
}));
