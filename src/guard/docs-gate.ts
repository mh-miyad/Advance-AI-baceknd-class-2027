import type { INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import cookieParser from 'cookie-parser';
import {
  urlencoded,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { z } from 'zod';
const LoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const OtpSchema = z.object({
  code: z.string().regex(/^\d{6}$/, '6-digit code required'),
});

const TokenPayloadSchema = z.object({
  stage: z.enum(['pending_2fa', 'verified']),
  exp: z.number(),
});

type AuthStage = z.infer<typeof TokenPayloadSchema>['stage'];

function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

function getCookie(req: Request, name: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' ? value : undefined;
}

function signToken(
  stage: AuthStage,
  ttlSeconds: number,
  secret: string,
): string {
  const payload = Buffer.from(
    JSON.stringify({ stage, exp: Date.now() + ttlSeconds * 1000 }),
  ).toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(
  token: string | undefined,
  expectedStage: AuthStage,
  secret: string,
): boolean {
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;

  const expectedSig = createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  if (!safeEqual(sig, expectedSig)) return false;

  try {
    const raw: unknown = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    );
    const parsed = TokenPayloadSchema.safeParse(raw);
    return (
      parsed.success &&
      parsed.data.stage === expectedStage &&
      parsed.data.exp > Date.now()
    );
  } catch {
    return false;
  }
}

function renderPage(title: string, body: string, error?: string): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#f4f4f5;font-family:system-ui}
  form{width:320px;padding:28px;border:1px solid #27272a;border-radius:10px;background:#18181b;display:grid;gap:12px}
  h2{margin:0 0 4px;font-size:18px}
  input{padding:10px;border-radius:6px;border:1px solid #3f3f46;background:#09090b;color:#fff;font-size:14px}
  button{padding:10px;border:0;border-radius:6px;background:#6366f1;color:#fff;font-weight:600;cursor:pointer}
  .err{color:#f87171;font-size:13px;margin:0}
</style></head><body>
  ${body}
  ${error ? `<script>document.querySelector('form')?.insertAdjacentHTML('afterbegin','<p class="err">${error}</p>')</script>` : ''}
</body></html>`;
}

export function setupProtectedDocs(
  app: INestApplication,
  document: OpenAPIObject,
): void {
  const docsUser = process.env.DOCS_USER;
  const docsPass = process.env.DOCS_PASS;
  const totpSecret = process.env.DOCS_TOTP_SECRET;
  const cookieSecret = process.env.DOCS_COOKIE_SECRET;

  if (!docsUser || !docsPass || !totpSecret || !cookieSecret) {
    throw new Error(
      'Missing DOCS_USER, DOCS_PASS, DOCS_TOTP_SECRET, or DOCS_COOKIE_SECRET in .env',
    );
  }

  const isProd = process.env.NODE_ENV === 'production';
  const cookieOpts = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: isProd,
    path: '/',
  };

  const totp = new OTPAuth.TOTP({
    issuer: 'AI-ChatBot-Docs',
    label: docsUser,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(totpSecret),
  });
  if (!isProd) {
    app.use('/docs-auth/setup', async (req: Request, res: Response) => {
      const pending = getCookie(req, 'docs_2fa');
      if (!verifyToken(pending, 'pending_2fa', cookieSecret)) {
        return res.redirect('/docs-auth/login');
      }

      const qrDataUrl = await QRCode.toDataURL(totp.toString());
      return res.type('html').send(
        renderPage(
          '2FA Setup',
          `<form method="GET" action="/docs-auth/2fa" style="text-align:center">
          <h2>Scan with Authenticator</h2>
          <img src="${qrDataUrl}" alt="2FA QR" style="margin:auto;border-radius:8px;width:220px" />
          <p style="font-size:12px;color:#a1a1aa;word-break:break-all">Key: ${totpSecret}</p>
          <button type="submit">Scanned → Enter OTP</button>
        </form>`,
        ),
      );
    });
  }
  app.use(cookieParser());
  app.use('/docs-auth', urlencoded({ extended: false }));
  app.use('/docs-auth/login', (req: Request, res: Response) => {
    const formHtml = `
      <form method="POST" action="/docs-auth/login">
        <h2>Step 1: Docs Login</h2>
        <input name="username" placeholder="Username" required autocomplete="username" />
        <input name="password" type="password" placeholder="Password" required autocomplete="current-password" />
        <button type="submit">Continue to 2FA</button>
      </form>`;

    if (req.method === 'GET') {
      return res.type('html').send(renderPage('Docs Login', formHtml));
    }

    const parsed = LoginSchema.safeParse(req.body);
    if (
      !parsed.success ||
      !safeEqual(parsed.data.username, docsUser) ||
      !safeEqual(parsed.data.password, docsPass)
    ) {
      return res
        .status(401)
        .type('html')
        .send(renderPage('Docs Login', formHtml, 'Invalid credentials'));
    }

    const pendingToken = signToken('pending_2fa', 180, cookieSecret);
    res.cookie('docs_2fa', pendingToken, { ...cookieOpts, maxAge: 180_000 });
    return res.redirect('/docs-auth/2fa');
  });

  app.use('/docs-auth/2fa', (req: Request, res: Response) => {
    const pending = getCookie(req, 'docs_2fa');
    if (!verifyToken(pending, 'pending_2fa', cookieSecret)) {
      return res.redirect('/docs-auth/login');
    }

    const formHtml = `
      <form method="POST" action="/docs-auth/2fa">
        <h2>Step 2: 2-Step Verification</h2>
        <input name="code" placeholder="6-digit Authenticator Code" inputmode="numeric" maxlength="6" required autofocus />
        <button type="submit">Verify & Unlock Docs</button>
      </form>`;

    if (req.method === 'GET') {
      return res.type('html').send(renderPage('2FA Verification', formHtml));
    }

    const parsed = OtpSchema.safeParse(req.body);
    const delta = parsed.success
      ? totp.validate({ token: parsed.data.code, window: 1 })
      : null;

    if (delta === null) {
      return res
        .status(401)
        .type('html')
        .send(
          renderPage('2FA Verification', formHtml, 'Invalid or expired code'),
        );
    }

    res.clearCookie('docs_2fa', { path: '/' });
    const sessionToken = signToken('verified', 7200, cookieSecret);
    res.cookie('docs_session', sessionToken, {
      ...cookieOpts,
      maxAge: 7_200_000,
    });
    return res.redirect('/docs');
  });

  // Logout
  app.use('/docs-auth/logout', (_req: Request, res: Response) => {
    res.clearCookie('docs_session', { path: '/' });
    res.clearCookie('docs_2fa', { path: '/' });
    return res.redirect('/docs-auth/login');
  });

  app.use('/docs', (req: Request, res: Response, next: NextFunction) => {
    const session = getCookie(req, 'docs_session');
    if (!verifyToken(session, 'verified', cookieSecret)) {
      return res.redirect('/docs-auth/login');
    }
    return next();
  });

  app.use(
    '/docs',
    apiReference({
      content: document,
      theme: 'deepSpace',
    }),
  );
}
