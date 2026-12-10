import { defineConfig } from 'vite';
import fs from 'node:fs';

// The app is a plain static bundle so the same build can run in a browser
// today and inside a thin desktop shell later without changes.
// GitHub Pages serves the project from /imperium/, the dev server from the root.

const WASM = 'node_modules/@wllama/wllama/esm/wasm/wllama.wasm';
const MODEL = 'qwen2.5-1.5b-instruct-q4_k_m.gguf';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/imperium/' : '/',
  server: { host: '127.0.0.1', port: 5173 },
  plugins: [
    {
      // wllama needs its wasm next to the page, and the local model must stay
      // out of the bundle. The dev server reads the GGUF straight from the
      // project folder; the build only ships the small wasm.
      name: 'local-mind-assets',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = (req.url ?? '').split('?')[0];
          const stripped = url.replace(/^\/imperium(?=\/|$)/, '');
          if (stripped === `/models/${MODEL}`) {
            if (!fs.existsSync(MODEL)) {
              res.statusCode = 404;
              res.end('model missing');
              return;
            }
            const stat = fs.statSync(MODEL);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Length', String(stat.size));
            fs.createReadStream(MODEL).pipe(res);
            return;
          }
          next();
        });
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = (req.url ?? '').split('?')[0];
          if (url === '/wllama.wasm') {
            res.setHeader('Content-Type', 'application/wasm');
            fs.createReadStream(WASM).pipe(res);
            return;
          }
          if (url === `/models/${MODEL}`) {
            if (!fs.existsSync(MODEL)) {
              res.statusCode = 404;
              res.end('model missing');
              return;
            }
            const stat = fs.statSync(MODEL);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Length', String(stat.size));
            fs.createReadStream(MODEL).pipe(res);
            return;
          }
          next();
        });
      },
      generateBundle() {
        if (fs.existsSync(WASM)) {
          this.emitFile({ type: 'asset', fileName: 'wllama.wasm', source: fs.readFileSync(WASM) });
        }
      }
    }
  ],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 5000
  }
}));
