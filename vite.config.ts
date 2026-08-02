import type { ServerResponse, IncomingMessage } from 'node:http'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'

// Dev-only CORS proxy for Bilibili APIs.
// In production the app remains a static frontend and relies on a public CORS proxy
// (configurable in settings) or manual subtitle fallback.
function bilibiliProxyPlugin(): Plugin {
  return {
    name: 'bilibili-proxy',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/api/proxy', async (req: IncomingMessage, res: ServerResponse) => {
        try {
          const parsed = new URL(req.url ?? '', `http://${req.headers.host ?? 'localhost'}`)
          const target = parsed.searchParams.get('url')
          if (!target) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.end('Missing url query parameter')
            return
          }

          const targetRes = await fetch(target, {
            headers: {
              'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Referer': 'https://www.bilibili.com/',
            },
          })

          res.statusCode = targetRes.status
          targetRes.headers.forEach((value, key) => {
            // Don't forward encoding-related headers; node will handle the response itself.
            const lower = key.toLowerCase()
            if (lower === 'content-encoding' || lower === 'transfer-encoding') return
            res.setHeader(key, value)
          })

          const buffer = await targetRes.arrayBuffer()
          res.end(Buffer.from(buffer))
        } catch (err) {
          res.statusCode = 502
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(err instanceof Error ? err.message : String(err))
        }
      })

      // Resolve short links like b23.tv by following redirects and returning the final URL.
      server.middlewares.use('/api/resolve', async (req: IncomingMessage, res: ServerResponse) => {
        try {
          const parsed = new URL(req.url ?? '', `http://${req.headers.host ?? 'localhost'}`)
          const target = parsed.searchParams.get('url')
          if (!target) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ error: 'Missing url query parameter' }))
            return
          }

          const targetRes = await fetch(target, {
            redirect: 'follow',
            headers: {
              'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Referer': 'https://www.bilibili.com/',
            },
          })

          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ url: targetRes.url, status: targetRes.status }))
        } catch (err) {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), bilibiliProxyPlugin()],
})
