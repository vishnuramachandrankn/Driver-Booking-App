import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  clean: true,
  // node:sqlite only exists with the prefix; don't let tsup strip it.
  removeNodeProtocol: false,
  // Bundle the workspace's shared TypeScript; keep real npm packages external.
  noExternal: ['@app/shared'],
});
