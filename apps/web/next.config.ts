import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { NextConfig } from 'next'

const monorepoRoot = path.resolve(process.cwd(), '../..')

/**
 * Loads monorepo-root `.env.local` (and `.env`) without external deps when
 * Next.js executes with `cwd = apps/web` (e.g. `pnpm --filter @metabook/web start`).
 * Never overwrites explicitly supplied shell env vars and never logs values.
 */
function loadMonorepoRootEnv(rootDir: string): void {
  const envFiles = ['.env.local', '.env']
  for (const filename of envFiles) {
    const filePath = path.join(rootDir, filename)
    if (!existsSync(filePath)) continue
    try {
      const content = readFileSync(filePath, 'utf8')
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#')) continue
        const eqIdx = line.indexOf('=')
        if (eqIdx <= 0) continue
        const key = line.slice(0, eqIdx).trim()
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
        if (process.env[key] !== undefined && process.env[key] !== '') continue
        let val = line.slice(eqIdx + 1).trim()
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1)
        }
        process.env[key] = val
      }
    } catch {
      // ignore unreadable env file
    }
  }
}

loadMonorepoRootEnv(monorepoRoot)

const nextConfig: NextConfig = {
  transpilePackages: [
    '@metabook/centaur-client',
    '@metabook/quant-engine',
    '@metabook/adapters',
    '@metabook/mcp-server',
  ],
  outputFileTracingIncludes: {
    '/api/og/receipt': ['./public/art/metabook-mascot.png'],
  },
  async headers() {
    return [
      {
        source: '/',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, s-maxage=120, stale-while-revalidate=600',
          },
        ],
      },
      {
        source: '/desk/:slug*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, s-maxage=120, stale-while-revalidate=600',
          },
        ],
      },
    ]
  },
  turbopack: {
    root: monorepoRoot,
    resolveAlias: {
      '@metabook/centaur-client': '../../packages/centaur-client/dist/index.js',
      '@metabook/quant-engine': '../../packages/quant-engine/dist/index.js',
      '@metabook/adapters': '../../packages/adapters/dist/index.js',
      '@metabook/mcp-server': '../../packages/mcp-server/dist/index.js',
    },
  },
  reactStrictMode: true,
  poweredByHeader: false,
}

export default nextConfig
