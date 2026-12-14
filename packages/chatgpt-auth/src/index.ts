import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AsyncEntry } from '@napi-rs/keyring';
import { createRemoteJWKSet, jwtVerify } from 'jose';
const ISSUER = 'https://auth.openai.com',
  AUTHORIZE = `${ISSUER}/api/accounts/authorize`,
  TOKEN = `${ISSUER}/api/accounts/oauth/token`,
  RESOURCE = 'https://api.openai.com/v1',
  REQUESTED_SCOPES = [
    'openid',
    'profile',
    'email',
    'offline_access',
    'resource.invoke',
    'chatgpt.tokens.use.direct',
  ],
  service = 'tobias-showcase-directoir',
  authDataRoot = path.resolve(process.env.TOBIAS_DATA_DIR || '.');
type Session = {
  email: string;
  name?: string;
  subject: string;
  clientId: string;
  hostId: string;
  idToken: string;
  accessToken: string;
  refreshToken: string;
  scopes: string[];
  expiresAt: number;
};
type Pending = {
  state: string;
  verifier: string;
  nonce: string;
  redirectUri: string;
  clientId: string;
  createdAt: number;
};
const pending = new Map<string, Pending>(),
  jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`));
let sessionCache: Session | null | undefined;
const encryptionKeyEntry = () => new AsyncEntry(service, 'chatgpt-encryption-key'),
  hostFile = path.join(authDataRoot, '.tobias', 'chatgpt-host-id'),
  sessionFile = path.join(authDataRoot, '.tobias', 'chatgpt-session.enc');

export function chatGPTScopes(granted?: string) {
  return (granted?.trim() ? granted.split(' ') : REQUESTED_SCOPES).filter(Boolean);
}
async function encryptionKey(create = false): Promise<Buffer | null> {
  try {
    const saved = await encryptionKeyEntry().getPassword();
    if (saved) return Buffer.from(saved, 'base64');
  } catch (error) {
    if (!create) return null;
    const key = randomBytes(32);
    await encryptionKeyEntry().setPassword(key.toString('base64'));
    return key;
  }
  if (!create) return null;
  const key = randomBytes(32);
  await encryptionKeyEntry().setPassword(key.toString('base64'));
  return key;
}
async function storedSession(): Promise<Session | null> {
  if (sessionCache !== undefined) return sessionCache;
  try {
    const envelope = JSON.parse(await readFile(sessionFile, 'utf8')) as {
        version: number;
        iv: string;
        tag: string;
        ciphertext: string;
      },
      key = await encryptionKey();
    if (!key) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const clear = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]);
    sessionCache = JSON.parse(clear.toString('utf8')) as Session;
    return sessionCache;
  } catch {
    sessionCache = null;
    return null;
  }
}
async function saveSession(session: Session) {
  const key = await encryptionKey(true);
  if (!key) throw new Error('Windows no pudo proteger la clave de cifrado de ChatGPT');
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv),
    ciphertext = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()]),
    envelope = JSON.stringify({
      version: 1,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    }),
    temporary = `${sessionFile}.${process.pid}.tmp`;
  await mkdir(path.dirname(sessionFile), { recursive: true });
  await writeFile(temporary, envelope, { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, sessionFile);
  sessionCache = session;
}
async function hostId(): Promise<string> {
  try {
    const saved = (await readFile(hostFile, 'utf8')).trim();
    if (saved.startsWith('urn:uuid:')) return saved;
  } catch {
    /* create below */
  }
  const value = `urn:uuid:${randomUUID()}`,
    temporary = `${hostFile}.${process.pid}.tmp`;
  await mkdir(path.dirname(hostFile), { recursive: true });
  await writeFile(temporary, value, { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, hostFile);
  return value;
}
export async function chatGPTStatus() {
  const session = await storedSession();
  return session
    ? {
        connected: true,
        email: session.email,
        name: session.name,
        sharing: session.scopes.includes('chatgpt.tokens.use.direct'),
      }
    : { connected: false, sharing: false };
}
export async function startChatGPTSignIn(origin: string) {
  const saved = await storedSession(),
    host = await hostId(),
    state = randomBytes(32).toString('base64url'),
    verifier = randomBytes(64).toString('base64url'),
    nonce = randomBytes(32).toString('base64url'),
    redirectUri = `${origin}/api/chatgpt/callback`,
    clientId = saved?.clientId ?? 'dynamic_agent_client';
  pending.set(state, { state, verifier, nonce, redirectUri, clientId, createdAt: Date.now() });
  const url = new URL(AUTHORIZE);
  for (const [k, v] of Object.entries({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: REQUESTED_SCOPES.join(' '),
    resource: RESOURCE,
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    ext_agent_host_id: host,
  }))
    url.searchParams.set(k, v);
  if (!saved) url.searchParams.set('agent_name_hint', 'tobIAs');
  else {
    url.searchParams.set('id_token_hint', saved.idToken);
    url.searchParams.set('login_hint', saved.email);
  }
  return url.href;
}
export async function completeChatGPTSignIn(query: unknown) {
  const params = query as Record<string, unknown>,
    state = typeof params.state === 'string' ? params.state : '',
    flow = pending.get(state);
  pending.delete(state);
  if (!flow || Date.now() - flow.createdAt > 600_000)
    throw new Error('La sesión de ChatGPT expiró');
  if (params.error) throw new Error('El acceso a ChatGPT no fue autorizado');
  if (typeof params.code !== 'string') throw new Error('ChatGPT no devolvió un código válido');
  const returnedClient = typeof params.client_id === 'string' ? params.client_id : flow.clientId,
    clientId = flow.clientId === 'dynamic_agent_client' ? returnedClient : flow.clientId;
  if (flow.clientId !== 'dynamic_agent_client' && returnedClient !== flow.clientId)
    throw new Error('La identidad del cliente no coincide');
  const token = await tokenRequest(
    new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code: params.code,
      code_verifier: flow.verifier,
      redirect_uri: flow.redirectUri,
      resource: RESOURCE,
    }),
  );
  if (!token.id_token) throw new Error('ChatGPT no devolvió una identidad verificable');
  const verified = await jwtVerify(token.id_token, jwks, { issuer: ISSUER, audience: clientId });
  const actualNonce = typeof verified.payload.nonce === 'string' ? verified.payload.nonce : '';
  if (
    actualNonce.length !== flow.nonce.length ||
    !timingSafeEqual(Buffer.from(actualNonce), Buffer.from(flow.nonce))
  )
    throw new Error('El nonce de identidad no coincide');
  const previous = await storedSession();
  if (
    previous &&
    flow.clientId !== 'dynamic_agent_client' &&
    verified.payload.sub !== previous.subject
  )
    throw new Error('La cuenta de ChatGPT no coincide con la conexión guardada');
  const scopes = chatGPTScopes(token.scope);
  if (!scopes.includes('chatgpt.tokens.use.direct'))
    throw new Error('La cuenta se conectó, pero no autorizó el uso del plan de ChatGPT');
  const name = typeof verified.payload.name === 'string' ? verified.payload.name : null;
  const session: Session = {
    email: String(verified.payload.email ?? ''),
    ...(name ? { name } : {}),
    subject: String(verified.payload.sub),
    clientId,
    hostId: await hostId(),
    idToken: token.id_token,
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    scopes,
    expiresAt: Date.now() + Number(token.expires_in) * 1000,
  };
  await saveSession(session);
  return session;
}
async function tokenRequest(body: URLSearchParams) {
  const response = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = (await response.json()) as Record<string, unknown>;
  if (!response.ok) throw new Error(`ChatGPT rechazó la autorización (${response.status})`);
  if (typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string')
    throw new Error('La respuesta de ChatGPT está incompleta');
  return data as {
    access_token: string;
    refresh_token: string;
    id_token?: string;
    scope?: string;
    expires_in: number;
  };
}
async function activeSession() {
  let session = await storedSession();
  if (!session) throw new Error('Conectá tu cuenta de ChatGPT en Studio');
  if (session.expiresAt > Date.now() + 60_000) return session;
  const token = await tokenRequest(
    new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: session.clientId,
      refresh_token: session.refreshToken,
      resource: RESOURCE,
    }),
  );
  session = {
    ...session,
    ...(token.id_token ? { idToken: token.id_token } : {}),
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    scopes: String(token.scope ?? session.scopes.join(' '))
      .split(' ')
      .filter(Boolean),
    expiresAt: Date.now() + Number(token.expires_in) * 1000,
  };
  await saveSession(session);
  return session;
}
export async function disconnectChatGPT() {
  const session = await storedSession();
  if (session) {
    try {
      const discovery = (await fetch(`${ISSUER}/.well-known/openid-configuration`).then(
        (response) => response.json(),
      )) as { revocation_endpoint?: string };
      if (discovery.revocation_endpoint)
        await fetch(discovery.revocation_endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            token: session.refreshToken,
            token_type_hint: 'refresh_token',
            client_id: session.clientId,
          }),
        });
    } catch {
      /* local sign-out still proceeds */
    }
  }
  try {
    await unlink(sessionFile);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  sessionCache = null;
}
export async function listChatGPTModels() {
  const session = await activeSession(),
    response = await fetch(`${RESOURCE}/models`, {
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
  if (!response.ok)
    throw new Error(`No se pudieron consultar los modelos de ChatGPT (${response.status})`);
  const data = (await response.json()) as {
    models?: Array<{ slug: string; display_name: string; visibility?: string }>;
  };
  return (data.models ?? [])
    .filter((model) => model.visibility === 'list')
    .map((model) => ({ id: model.slug, name: model.display_name }));
}
export async function chatGPTObject(input: {
  model: string;
  instructions: string;
  prompt: string;
}) {
  const session = await activeSession(),
    response = await fetch(`${RESOURCE}/responses`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: input.model,
        instructions: input.instructions,
        input: [{ role: 'user', content: input.prompt }],
        store: false,
        stream: true,
      }),
    });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(responseError(response.status, detail, response.headers.get('x-request-id')));
  }
  if (!response.body) throw new Error('ChatGPT devolvió una respuesta vacía');
  const text = await readChatGPTStream(response.body, response.headers.get('x-request-id'));
  const normalized = text
    .trim()
    .replace(/^\`\`\`(?:json)?\s*/i, '')
    .replace(/\s*\`\`\`$/, '');
  try {
    return JSON.parse(normalized) as unknown;
  } catch {
    throw new Error(
      'ChatGPT terminó la respuesta, pero devolvió un formato inválido. Probá nuevamente o elegí otro modelo.',
    );
  }
}

type ChatGPTStreamEvent = {
  type?: string;
  delta?: string;
  code?: string;
  message?: string;
  error?: { code?: string; message?: string };
  response?: {
    status?: string;
    error?: { code?: string; message?: string };
    incomplete_details?: { reason?: string };
  };
};

export async function readChatGPTStream(
  stream: ReadableStream<Uint8Array>,
  requestId: string | null = null,
) {
  let buffer = '';
  let text = '';
  let completed = false;
  let failure = '';
  const eventTypes = new Set<string>();
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const consume = (part: string) => {
    for (const line of part.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      let event: ChatGPTStreamEvent;
      try {
        event = JSON.parse(raw) as ChatGPTStreamEvent;
      } catch {
        failure = 'ChatGPT envió un evento de respuesta inválido.';
        continue;
      }
      if (event.type) eventTypes.add(event.type);
      if (event.type === 'response.output_text.delta') text += event.delta ?? '';
      if (event.type === 'response.completed' || event.type === 'response.done') completed = true;
      if (
        event.type === 'response.failed' ||
        event.type === 'response.incomplete' ||
        event.type === 'error'
      ) {
        const code =
          event.response?.error?.code ??
          event.error?.code ??
          event.code ??
          event.response?.incomplete_details?.reason ??
          '';
        const message =
          event.response?.error?.message ?? event.error?.message ?? event.message ?? '';
        failure = describeChatGPTFailure(code, message);
      }
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer = `${buffer}${decoder.decode(value, { stream: true })}`.replace(/\r\n?/g, '\n');
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) consume(part);
  }
  buffer = `${buffer}${decoder.decode()}`.replace(/\r\n?/g, '\n');
  if (buffer.trim()) consume(buffer);
  const request = requestId ? ` Código de soporte: ${requestId}.` : '';
  if (failure) throw new Error(`${failure}${request}`);
  if (!completed)
    throw new Error(
      `ChatGPT interrumpió la respuesta antes de terminar. No se consumió un storyboard incompleto. Probá nuevamente o elegí otro modelo.${request}`,
    );
  return text;
}

export function describeChatGPTFailure(code: string, message: string, status = 0) {
  const cause = `${code} ${message}`.toLowerCase();
  if (status === 401 || /unauthorized|invalid.*token|expired.*token/.test(cause))
    return 'La autorización de ChatGPT venció o dejó de ser válida. Reconectá ChatGPT desde Configuración.';
  if (status === 402 || /insufficient_quota|quota|billing|credit|balance/.test(cause))
    return 'ChatGPT rechazó la solicitud por cuota, saldo o facturación. Revisá los límites de uso de la cuenta conectada.';
  if (status === 429 || /rate.?limit|too many requests/.test(cause))
    return 'ChatGPT alcanzó temporalmente el límite de solicitudes de tu plan. Esperá unos minutos y volvé a intentarlo.';
  if (/model.*not.*found|unsupported.*model|model_not_found|does not exist/.test(cause))
    return 'El modelo elegido ya no está disponible para esta cuenta. Elegí otro modelo e intentá nuevamente.';
  if (/context_length|max.*context|too many tokens/.test(cause))
    return 'El repositorio y la interfaz superaron el contexto que admite el modelo. Elegí un modelo con mayor capacidad.';
  if (/max_output|max_tokens|length/.test(cause))
    return 'ChatGPT alcanzó el límite de salida antes de completar el storyboard. Probá otro modelo o una composición más corta.';
  if (/content_filter|safety|policy/.test(cause))
    return 'ChatGPT detuvo la respuesta por sus filtros de seguridad. Revisá el contenido del repositorio o probá otro modelo.';
  return (
    message.trim() ||
    code.trim() ||
    'ChatGPT interrumpió la respuesta sin informar una causa específica.'
  );
}

function responseError(status: number, body: string, requestId: string | null) {
  let message = '';
  try {
    const data = JSON.parse(body) as {
      detail?: string;
      error?: { code?: string; message?: string; param?: string };
    };
    message = data.error?.message ?? data.detail ?? data.error?.code ?? '';
    if (data.error?.param) message += ` [${data.error.param}]`;
  } catch {
    message = body.slice(0, 500);
  }
  const description = describeChatGPTFailure('', message, status);
  return `${description}${requestId ? ` Código de soporte: ${requestId}.` : ''}`;
}
