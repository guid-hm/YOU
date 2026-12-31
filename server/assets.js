import { readdirSync } from 'node:fs'
import { join } from 'node:path'
export const mime = {
  '.html': 'text/html; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

// Only the public application shell belongs in the service worker and production server.
export function shellFiles(dist) {
  return [
    'index.html',
    'manifest.webmanifest',
    'transit.svg',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-512.png',
    ...readdirSync(join(dist, 'assets'))
      .filter((f) => /^[\w-]+\.(?:js|css|woff2?)$/.test(f))
      .sort()
      .map((f) => 'assets/' + f),
  ]
}
