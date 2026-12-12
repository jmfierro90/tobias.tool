import Fastify from 'fastify';
import { createHash, createPrivateKey, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SignJWT } from 'jose';
import { z } from 'zod';

const Env = z.object({
  TOBIAS_GITHUB_APP_ID: z.string().min(1),
  TOBIAS_GITHUB_APP_SLUG: z.string().regex(/^[a-z0-9-]+$/),
  TOBIAS_GITHUB_PRIVATE_KEY: z.string().min(40),
  TOBIAS_GITHUB_BROKER_DATA: z.string().default('.tobias-github-broker'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
});
const env = Env.parse(process.env);
const app = Fastify({ logger: true, bodyLimit: 16_000 });
type Pending = { callbackUrl: string; challenge: string; installationId?: number; codeHash?: string; expiresAt: number };
type Connection = { installationId: number; tokenHash: string };
const pending = new Map<string, Pending>();
const connections = new Map<string, Connection>();
const connectionsFile = path.resolve(env.TOBIAS_GITHUB_BROKER_DATA, 'connections.json');
const sha256 = (value: string) => createHash('sha256').update(value).digest('base64url');
const secret = () => randomBytes(32).toString('base64url');

try {
  const saved = z.array(z.object({ installationId: z.number().int(), tokenHash: z.string() })).parse(JSON.parse(await readFile(connectionsFile, 'utf8')));
  for (const item of saved) connections.set(item.tokenHash, item);
} catch { /* The broker may be starting for the first time. */ }
async function persistConnections() {
  await mkdir(path.dirname(connectionsFile), { recursive: true });
  await writeFile(connectionsFile, `${JSON.stringify([...connections.values()], null, 2)}\n`, { mode: 0o600 });
}

function localCallback(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('El callback debe pertenecer a la aplicación local');
  return url.toString();
}
async function appJwt() {
  const key = createPrivateKey(env.TOBIAS_GITHUB_PRIVATE_KEY.replace(/\\n/g, '\n'));
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({}).setProtectedHeader({ alg: 'RS256' }).setIssuedAt(now - 30).setExpirationTime(now + 540).setIssuer(env.TOBIAS_GITHUB_APP_ID).sign(key);
}
async function github<T>(route: string, init: RequestInit = {}) {
  const response = await fetch(`https://api.github.com${route}`, { ...init, headers: {
    accept: 'application/vnd.github+json', authorization: `Bearer ${await appJwt()}`,
    'x-github-api-version': '2022-11-28', 'user-agent': 'tobIAs-github-broker', ...init.headers,
  }});
  const body = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(body.message || `GitHub respondió con HTTP ${response.status}`);
  return body;
}
function connection(authorization: string | undefined) {
  const token = authorization?.replace(/^Bearer\s+/i, '') || '';
  const id = sha256(token), value = connections.get(id);
  if (!value || value.tokenHash !== id) throw new Error('Sesión de GitHub inválida');
  return { id, value };
}

app.post('/v1/github/sessions', async (request, reply) => {
  const parsed = z.object({ callbackUrl: z.string().url(), codeChallenge: z.string().min(20).max(100) }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Solicitud de conexión inválida' });
  try {
    const state = secret();
    pending.set(state, { callbackUrl: localCallback(parsed.data.callbackUrl), challenge: parsed.data.codeChallenge, expiresAt: Date.now() + 10 * 60_000 });
    return { state, authorizationUrl: `https://github.com/apps/${env.TOBIAS_GITHUB_APP_SLUG}/installations/new?state=${encodeURIComponent(state)}` };
  } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) }); }
});

app.get('/v1/github/callback', async (request, reply) => {
  const query = request.query as { state?: string; installation_id?: string; setup_action?: string };
  const item = query.state ? pending.get(query.state) : undefined, installationId = Number(query.installation_id);
  if (!item || item.expiresAt < Date.now() || !Number.isSafeInteger(installationId)) return reply.code(400).send({ error: 'La instalación de GitHub es inválida o expiró' });
  if (!['install', 'update'].includes(query.setup_action || '')) return reply.code(400).send({ error: 'GitHub no confirmó la instalación' });
  try {
    await github(`/app/installations/${installationId}`);
    const code = secret();
    item.installationId = installationId; item.codeHash = sha256(code);
    const callback = new URL(item.callbackUrl);
    callback.searchParams.set('state', query.state!); callback.searchParams.set('code', code);
    return reply.redirect(callback.toString());
  } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) }); }
});

app.post('/v1/github/exchange', async (request, reply) => {
  const parsed = z.object({ state: z.string(), code: z.string(), verifier: z.string() }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Intercambio inválido' });
  const item = pending.get(parsed.data.state);
  if (!item || item.expiresAt < Date.now() || !item.installationId || item.codeHash !== sha256(parsed.data.code) || item.challenge !== sha256(parsed.data.verifier)) return reply.code(401).send({ error: 'La autorización de GitHub es inválida o expiró' });
  pending.delete(parsed.data.state);
  const token = secret(), tokenHash = sha256(token);
  connections.set(tokenHash, { installationId: item.installationId, tokenHash });
  await persistConnections();
  return { connectionToken: token };
});

app.get('/v1/github/status', async (request, reply) => {
  try {
    const { value } = connection(request.headers.authorization);
    const installation = await github<{ account: { login: string; avatar_url?: string }; repository_selection: 'all' | 'selected' }>(`/app/installations/${value.installationId}`);
    return { connected: true, login: installation.account.login, avatarUrl: installation.account.avatar_url, repositorySelection: installation.repository_selection };
  } catch (error) { return reply.code(401).send({ error: error instanceof Error ? error.message : String(error) }); }
});
app.post('/v1/github/token', async (request, reply) => {
  try {
    const { value } = connection(request.headers.authorization);
    const result = await github<{ token: string }>(`/app/installations/${value.installationId}/access_tokens`, { method: 'POST' });
    return { token: result.token };
  } catch (error) { return reply.code(401).send({ error: error instanceof Error ? error.message : String(error) }); }
});
app.delete('/v1/github/session', async (request, reply) => {
  try {
    connections.delete(connection(request.headers.authorization).id);
    await persistConnections();
    return { ok: true };
  }
  catch (error) { return reply.code(401).send({ error: error instanceof Error ? error.message : String(error) }); }
});
app.get('/health', async () => ({ ok: true }));
await app.listen({ host: '0.0.0.0', port: env.PORT });
