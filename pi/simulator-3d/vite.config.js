import { defineConfig } from 'vite'

// The page is served by run.py from dist/ (npm run build). During development
// (npm run dev, port 5174) /ws is forwarded to a running run.py.
export default defineConfig({
  base: './',
  server: { port: 5174, strictPort: true, proxy: { '/ws': { target: 'ws://127.0.0.1:8090', ws: true } } },
  build: { chunkSizeWarningLimit: 900 },
})
