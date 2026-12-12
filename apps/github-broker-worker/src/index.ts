import { importPKCS8, SignJWT } from 'jose';

type D1Result<T> = { results: T[]; success: boolean };
type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
};
type D1Database = {
  prepare(query: string): D1Statement;
  batch(statements: D1Statement[]): Promise<D1Result<unknown>[]>;
};
type Env = {
  DB: D1Database;
  GITHUB_APP_ID: string;
  GITHUB_APP_SLUG: string;
  GITHUB_PRIVATE_KEY: string;
};
type Pending = {
  callback_url: string;
  challenge: string;
  installation_id: number | null;
  code_hash: string | null;
  expires_at: number;
};
type Connection = { installation_id: number };

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const error = (message: string, status = 400) => json({ error: message }, status);
const message = (value: unknown) => (value instanceof Error ? value.message : String(value));

function bytes(value: Uint8Array) {
  let binary = '';
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function secret() {
  const value = new Uint8Array(32);
  crypto.getRandomValues(value);
  return bytes(value);
}
async function sha256(value: string) {
  return bytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}
function localCallback(value: unknown) {
  if (typeof value !== 'string') throw new Error('El callback local es inválido');
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname))
    throw new Error('El callback debe pertenecer a la aplicación local');
  return url.toString();
}
async function requestBody(request: Request) {
  const length = Number(request.headers.get('content-length') || '0');
  if (length > 16_000) throw new Error('La solicitud es demasiado grande');
  return (await request.json()) as Record<string, unknown>;
}
async function appJwt(env: Env) {
  const key = await importPKCS8(env.GITHUB_PRIVATE_KEY.replace(/\\n/g, '\n'), 'RS256');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt(now - 30)
    .setExpirationTime(now + 540)
    .setIssuer(env.GITHUB_APP_ID)
    .sign(key);
}
async function github<T>(env: Env, route: string, init: RequestInit = {}) {
  const response = await fetch(`https://api.github.com${route}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${await appJwt(env)}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'tobIAs-github-broker',
      ...init.headers,
    },
  });
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(body.message || `GitHub respondió con HTTP ${response.status}`);
  return body;
}
async function connection(request: Request, env: Env) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare('SELECT installation_id FROM connections WHERE token_hash = ?')
    .bind(tokenHash)
    .first<Connection>();
  if (!row) throw new Error('Sesión de GitHub inválida');
  return { tokenHash, installationId: row.installation_id };
}

async function createSession(request: Request, env: Env) {
  const body = await requestBody(request);
  const callbackUrl = localCallback(body.callbackUrl);
  if (typeof body.codeChallenge !== 'string' || body.codeChallenge.length < 20 || body.codeChallenge.length > 100)
    return error('Solicitud de conexión inválida');
  const state = secret();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pending_connections WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO pending_connections (state, callback_url, challenge, expires_at) VALUES (?, ?, ?, ?)')
      .bind(state, callbackUrl, body.codeChallenge, Date.now() + 10 * 60_000),
  ]);
  return json({
    state,
    authorizationUrl: `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new?state=${encodeURIComponent(state)}`,
  });
}

async function callback(url: URL, env: Env) {
  const state = url.searchParams.get('state') || '';
  const installationId = Number(url.searchParams.get('installation_id'));
  const setupAction = url.searchParams.get('setup_action');
  const pending = await env.DB.prepare('SELECT callback_url, challenge, installation_id, code_hash, expires_at FROM pending_connections WHERE state = ?')
    .bind(state)
    .first<Pending>();
  if (!pending || pending.expires_at < Date.now() || !Number.isSafeInteger(installationId))
    return error('La instalación de GitHub es inválida o expiró');
  if (!['install', 'update'].includes(setupAction || '')) return error('GitHub no confirmó la instalación');
  await github(env, `/app/installations/${installationId}`);
  const code = secret();
  await env.DB.prepare('UPDATE pending_connections SET installation_id = ?, code_hash = ? WHERE state = ?')
    .bind(installationId, await sha256(code), state)
    .run();
  const target = new URL(pending.callback_url);
  target.searchParams.set('state', state);
  target.searchParams.set('code', code);
  return Response.redirect(target.toString(), 302);
}

async function exchange(request: Request, env: Env) {
  const body = await requestBody(request);
  if (typeof body.state !== 'string' || typeof body.code !== 'string' || typeof body.verifier !== 'string')
    return error('Intercambio inválido');
  const pending = await env.DB.prepare('SELECT callback_url, challenge, installation_id, code_hash, expires_at FROM pending_connections WHERE state = ?')
    .bind(body.state)
    .first<Pending>();
  if (!pending || pending.expires_at < Date.now() || !pending.installation_id || pending.code_hash !== await sha256(body.code) || pending.challenge !== await sha256(body.verifier))
    return error('La autorización de GitHub es inválida o expiró', 401);
  const token = secret(), tokenHash = await sha256(token);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pending_connections WHERE state = ?').bind(body.state),
    env.DB.prepare('INSERT INTO connections (token_hash, installation_id, created_at) VALUES (?, ?, ?)')
      .bind(tokenHash, pending.installation_id, Date.now()),
  ]);
  return json({ connectionToken: token });
}

async function status(request: Request, env: Env) {
  const { installationId } = await connection(request, env);
  const installation = await github<{ account: { login: string; avatar_url?: string }; repository_selection: 'all' | 'selected' }>(env, `/app/installations/${installationId}`);
  return json({ connected: true, login: installation.account.login, avatarUrl: installation.account.avatar_url, repositorySelection: installation.repository_selection });
}
async function token(request: Request, env: Env) {
  const { installationId } = await connection(request, env);
  const result = await github<{ token: string }>(env, `/app/installations/${installationId}/access_tokens`, { method: 'POST' });
  return json({ token: result.token });
}
async function disconnect(request: Request, env: Env) {
  const { tokenHash } = await connection(request, env);
  await env.DB.prepare('DELETE FROM connections WHERE token_hash = ?').bind(tokenHash).run();
  return json({ ok: true });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url), route = `${request.method} ${url.pathname}`;
      if (route === 'GET /health') return json({ ok: true });
      if (route === 'GET /health/github') {
        const application = await github<{ slug: string }>(env, '/app');
        return json({ ok: true, slug: application.slug });
      }
      if (route === 'POST /v1/github/sessions') return await createSession(request, env);
      if (route === 'GET /v1/github/callback') return await callback(url, env);
      if (route === 'POST /v1/github/exchange') return await exchange(request, env);
      if (route === 'GET /v1/github/status') return await status(request, env);
      if (route === 'POST /v1/github/token') return await token(request, env);
      if (route === 'DELETE /v1/github/session') return await disconnect(request, env);
      return error('Not found', 404);
    } catch (cause) {
      const unauthorized = message(cause).includes('Sesión de GitHub');
      return error(message(cause), unauthorized ? 401 : 400);
    }
  },
};
