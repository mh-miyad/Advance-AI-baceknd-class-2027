import type { INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const record = attempts.get(ip);
  if (!record || now > record.resetAt) return false;
  return record.count >= MAX_ATTEMPTS;
}

function recordFailure(ip: string): void {
  const now = Date.now();

  if (attempts.size > 5_000) attempts.clear();

  const record = attempts.get(ip);
  if (!record || now > record.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    record.count += 1;
  }
}

export function setupSimpleSecureDocs(
  app: INestApplication,
  document: OpenAPIObject,
  isFastify = true,
): void {
  if (process.env.DOCS_ENABLED !== 'true') return;

  const docsUser = process.env.DOCS_USER;
  const docsPass = process.env.DOCS_PASS;

  if (!docsUser || !docsPass) {
    throw new Error(
      'DOCS_ENABLED=true give .env-এ DOCS_USER and DOCS_PASS must be enter',
    );
  }

  app.use(
    '/docs',
    (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');

      const ip =
        (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
        req.socket.remoteAddress ||
        'unknown';

      if (isRateLimited(ip)) {
        res.statusCode = 429;
        res.end('Too many failed attempts. Try again later.');
        return;
      }

      const authHeader = req.headers.authorization ?? '';
      if (authHeader.startsWith('Basic ')) {
        const decoded = Buffer.from(authHeader.slice(6), 'base64').toString(
          'utf8',
        );

        const sep = decoded.indexOf(':');

        if (sep !== -1) {
          const user = decoded.slice(0, sep);
          const pass = decoded.slice(sep + 1);

          if (safeEqual(user, docsUser) && safeEqual(pass, docsPass)) {
            attempts.delete(ip);
            return next();
          }
        }
        recordFailure(ip);
      }

      res.statusCode = 401;
      res.setHeader('WWW-Authenticate', 'Basic realm="Protected API Docs"');
      res.end('Authentication required');
    },
  );

  app.use(
    '/docs',
    apiReference({
      content: document,
      theme: 'deepSpace',
      withFastify: isFastify,
    }),
  );
}
