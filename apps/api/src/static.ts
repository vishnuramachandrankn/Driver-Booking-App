import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** The three web apps share one address: customer at /, driver at /driver/, ops at /ops/. */
const APPS = [
  { prefix: '/driver/', dir: 'driver' },
  { prefix: '/ops/', dir: 'admin' },
  { prefix: '/', dir: 'customer' },
];

// Works from both src/ (dev) and dist/ (built): both sit one level below apps/api/.
const appsDir = fileURLToPath(new URL('../../', import.meta.url));

const setHeaders = (res: { setHeader(k: string, v: string): void }, path: string) => {
  const p = path.replaceAll(String.fromCharCode(92), '/'); // Windows path separators
  if (/\/assets\//.test(p)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  // The service worker and HTML must always be fresh, or phones keep running an old version.
  else res.setHeader('Cache-Control', 'no-cache');
};

/** Serves the built web apps, if they have been built (`npm run build`). */
export async function serveWebApps(app: FastifyInstance) {
  const apps = APPS.map((a) => ({ ...a, root: `${appsDir}${a.dir}/dist` })).filter((a) => existsSync(`${a.root}/index.html`));
  if (!apps.length) return false;

  for (const [i, a] of apps.entries()) {
    await app.register(fastifyStatic, {
      root: a.root,
      prefix: a.prefix,
      decorateReply: i === 0,
      wildcard: false,
      cacheControl: false, // our own headers below
      setHeaders,
    });
  }

  app.get('/driver', (_req, reply) => reply.redirect('/driver/'));
  app.get('/ops', (_req, reply) => reply.redirect('/ops/'));

  // Unknown paths inside an app load that app (single-page apps); unknown API paths stay 404.
  app.setNotFoundHandler((req, reply) => {
    const url = req.url.split('?')[0];
    if (req.method !== 'GET' || url.startsWith('/api/') || url.startsWith('/socket.io/')) {
      return reply.status(404).send({ error: 'Not found' });
    }
    const target = apps.find((a) => url.startsWith(a.prefix));
    if (!target) return reply.status(404).send({ error: 'Not found' });
    reply.header('Cache-Control', 'no-cache');
    return reply.sendFile('index.html', target.root);
  });
  return true;
}
