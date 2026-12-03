import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'

function buildSha(): string {
  const fromHost = process.env.RENDER_GIT_COMMIT
  if (fromHost) return fromHost.slice(0, 7)
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
}

export default defineConfig({
  define: { __BUILD_SHA__: JSON.stringify(buildSha()) },
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
})
