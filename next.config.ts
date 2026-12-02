import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  // A second build folder, so a preview can be built while the real consoles keep running.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // These run as plain Node modules on the server: a native database driver, and the Agent SDK,
  // which starts its own process.
  serverExternalPackages: ['better-sqlite3', '@anthropic-ai/claude-agent-sdk', '@modelcontextprotocol/sdk'],
  // Phones on the same network open the dev server too.
  allowedDevOrigins: ['*.local', '192.168.*.*', '172.20.*.*', '10.*.*.*'],
};
export default config;
