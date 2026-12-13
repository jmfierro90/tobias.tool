import { createHash, randomBytes } from 'node:crypto';
import { AsyncEntry } from '@napi-rs/keyring';

const service = 'tobias-showcase-directoir';
const sessionEntry = new AsyncEntry(service, 'github-app-session');
const pendingEntry = new AsyncEntry(service, 'github-app-pending');
const defaultBrokerUrl = 'https://tobias-github-broker.jmfierro90.workers.dev';
type BrokerSession = { token: string; brokerUrl: string };
type PendingConnection = { state: string; verifier: string; brokerUrl: string };

async function stored(entry: AsyncEntry) {
  try { return await entry.getPassword(); } catch { return null; }
}
function brokerUrl() {
  return (process.env.TOBIAS_GITHUB_BROKER_URL || defaultBrokerUrl).trim().replace(/\/$/, '');
}
function parse<T>(value: string | null): T | null {
  if (!value) return null;
  try { return JSON.parse(value) as T; } catch { return null; }
}
async function brokerRequest<T>(url: string, route: string, init: RequestInit = {}, token?: string) {
  const response = await fetch(`${url}${route}`, {
    ...init,
    headers: {
      accept: 'application/json',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `El servicio de GitHub respondió con HTTP ${response.status}`);
  return body;
}

export async function githubStatus() {
  const configured = Boolean(brokerUrl());
  const session = parse<BrokerSession>(await stored(sessionEntry));
  if (!session) return { configured, connected: false };
  try {
    const status = await brokerRequest<{ connected: true; login: string; avatarUrl?: string; repositorySelection: 'all' | 'selected' }>(session.brokerUrl, '/v1/github/status', {}, session.token);
    return { configured: true, ...status };
  } catch {
    await sessionEntry.deletePassword().catch(() => false);
    return { configured, connected: false };
  }
}

export async function startGitHubAppConnection(callbackUrl: string) {
  const url = brokerUrl();
  if (!url) throw new Error('La GitHub App todavía no tiene configurado su servicio de autenticación');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const result = await brokerRequest<{ state: string; authorizationUrl: string }>(url, '/v1/github/sessions', {
    method: 'POST', body: JSON.stringify({ callbackUrl, codeChallenge: challenge }),
  });
  await pendingEntry.setPassword(JSON.stringify({ state: result.state, verifier, brokerUrl: url }));
  return { authorizationUrl: result.authorizationUrl };
}

export async function completeGitHubAppConnection(query: unknown) {
  const values = query as { code?: string; state?: string; error?: string };
  if (values.error) throw new Error(values.error);
  const pending = parse<PendingConnection>(await stored(pendingEntry));
  if (!pending || !values.code || values.state !== pending.state) throw new Error('La autorización de GitHub es inválida o expiró');
  const result = await brokerRequest<{ connectionToken: string }>(pending.brokerUrl, '/v1/github/exchange', {
    method: 'POST', body: JSON.stringify({ state: pending.state, code: values.code, verifier: pending.verifier }),
  });
  await sessionEntry.setPassword(JSON.stringify({ token: result.connectionToken, brokerUrl: pending.brokerUrl }));
  await pendingEntry.deletePassword().catch(() => false);
}

export async function disconnectGitHub() {
  const session = parse<BrokerSession>(await stored(sessionEntry));
  if (session) await brokerRequest(session.brokerUrl, '/v1/github/session', { method: 'DELETE' }, session.token).catch(() => undefined);
  await sessionEntry.deletePassword().catch(() => false);
  await pendingEntry.deletePassword().catch(() => false);
}

export async function githubToken() {
  const session = parse<BrokerSession>(await stored(sessionEntry));
  if (!session) return null;
  const result = await brokerRequest<{ token: string }>(session.brokerUrl, '/v1/github/token', { method: 'POST' }, session.token);
  return result.token;
}

export async function githubRepositories() {
  const token = await githubToken();
  if (!token) throw new Error('Conectá GitHub desde Configuración');
  const response = await fetch('https://api.github.com/installation/repositories?per_page=100', { headers: {
    accept: 'application/vnd.github+json', authorization: `Bearer ${token}`,
    'x-github-api-version': '2022-11-28', 'user-agent': 'tobIAs-local-studio',
  }});
  const body = (await response.json().catch(() => ({}))) as { repositories?: Array<{ name: string; full_name: string; clone_url: string; private: boolean; description: string | null; updated_at: string; language: string | null }>; message?: string };
  if (!response.ok) throw new Error(body.message || `GitHub respondió con HTTP ${response.status}`);
  return (body.repositories ?? []).map((repository) => ({
    name: repository.name, nameWithOwner: repository.full_name, url: repository.clone_url,
    isPrivate: repository.private, technology: repository.language ?? 'Sin detectar',
    description: repository.description, updatedAt: repository.updated_at,
  }));
}
