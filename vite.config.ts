import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In dev, /api goes to server.mjs (./start.sh), which holds the Plunk keys.
export default defineConfig({
  plugins: [react()],
  server: { port: 5180, proxy: { '/api': 'http://127.0.0.1:8787' } },
})
