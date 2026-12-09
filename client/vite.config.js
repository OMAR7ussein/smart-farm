import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// In development the API runs on :4000; proxying /api keeps the app and the
// API on one origin, so the httpOnly refresh cookie (SameSite=Strict) works.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': 'http://localhost:4000' },
  },
})
