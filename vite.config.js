import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { databasePlugin } from './server/api.js'

export default defineConfig({
  plugins: [react(), databasePlugin()],
  server: {
    cors: false,
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/*.you-backup',
        '**/*.dump',
        '**/YOU-*.json',
      ],
    },
  },
  preview: { host: '127.0.0.1', cors: false },
})
