import { AsyncEntry } from '@napi-rs/keyring';

export const providerIds = ['openrouter', 'openai', 'anthropic', 'google'] as const;
export type ProviderId = (typeof providerIds)[number];
export type ProviderDefinition = {
  id: ProviderId;
  name: string;
  company: string;
  description: string;
  auth: 'oauth' | 'api-key';
  keyUrl: string;
  docsUrl: string;
  keyPrefix: string;
  defaultModel: string;
  env: string;
};

export const providers: ProviderDefinition[] = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    company: 'OpenRouter',
    description: 'Un login para elegir modelos de OpenAI, Anthropic, Google y más.',
    auth: 'oauth',
    keyUrl: 'https://openrouter.ai/settings/keys',
    docsUrl: 'https://openrouter.ai/docs/use-cases/oauth-pkce',
    keyPrefix: 'sk-or-',
    defaultModel: 'openai/gpt-5-mini',
    env: 'OPENROUTER_API_KEY',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    company: 'OpenAI',
    description: 'Conexión directa con modelos GPT usando tu proyecto y facturación de API.',
    auth: 'api-key',
    keyUrl: 'https://platform.openai.com/api-keys',
    docsUrl: 'https://developers.openai.com/api/docs/quickstart',
    keyPrefix: 'sk-',
    defaultModel: 'gpt-5-mini',
    env: 'OPENAI_API_KEY',
  },
  {
    id: 'anthropic',
    name: 'Claude',
    company: 'Anthropic',
    description: 'Conexión directa con Claude mediante una clave de Anthropic Console.',
    auth: 'api-key',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    docsUrl: 'https://platform.claude.com/docs/en/manage-claude/api-keys',
    keyPrefix: 'sk-ant-',
    defaultModel: 'claude-sonnet-4-5',
    env: 'ANTHROPIC_API_KEY',
  },
  {
    id: 'google',
    name: 'Gemini',
    company: 'Google',
    description: 'Conexión directa con Gemini mediante una clave de Google AI Studio.',
    auth: 'api-key',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/get-started',
    keyPrefix: '',
    defaultModel: 'gemini-2.5-flash',
    env: 'GEMINI_API_KEY',
  },
];

const service = 'tobias-showcase-directoir';
export function isProviderId(value: string): value is ProviderId {
  return providerIds.includes(value as ProviderId);
}
export function getProvider(id: ProviderId): ProviderDefinition {
  return providers.find((provider) => provider.id === id)!;
}
export async function getCredential(id: ProviderId): Promise<string | null> {
  const envValue = process.env[getProvider(id).env];
  if (envValue) return envValue;
  try {
    return await new AsyncEntry(service, id).getPassword();
  } catch {
    return null;
  }
}
export async function getCredentialSource(id: ProviderId): Promise<'environment' | 'vault' | null> {
  if (process.env[getProvider(id).env]) return 'environment';
  try {
    return (await new AsyncEntry(service, id).getPassword()) ? 'vault' : null;
  } catch {
    return null;
  }
}
export async function saveCredential(id: ProviderId, key: string): Promise<void> {
  await new AsyncEntry(service, id).setPassword(key);
}
export async function deleteCredential(id: ProviderId): Promise<void> {
  const definition = getProvider(id);
  if (process.env[definition.env])
    throw new Error(
      `La conexión proviene de ${definition.env}. Quitá esa variable de entorno y reiniciá Studio.`,
    );
  const entry = new AsyncEntry(service, id);
  await entry.deletePassword();
  try {
    if (await entry.getPassword())
      throw new Error('La credencial continúa presente en el almacén seguro');
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'La credencial continúa presente en el almacén seguro'
    )
      throw error;
  }
}

export async function testCredential(
  id: ProviderId,
  key: string,
): Promise<{ ok: boolean; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    let url: string;
    let headers: Record<string, string> = {};
    if (id === 'openai') {
      url = 'https://api.openai.com/v1/models';
      headers.Authorization = `Bearer ${key}`;
    } else if (id === 'anthropic') {
      url = 'https://api.anthropic.com/v1/models';
      headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
    } else if (id === 'google') {
      url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`;
    } else {
      url = 'https://openrouter.ai/api/v1/models';
      headers.Authorization = `Bearer ${key}`;
    }
    const response = await fetch(url, { headers, signal: controller.signal });
    if (response.ok) return { ok: true, message: 'Conexión verificada' };
    if (response.status === 401 || response.status === 403)
      return { ok: false, message: 'La credencial fue rechazada por el proveedor' };
    return { ok: false, message: `El proveedor respondió con HTTP ${response.status}` };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error && error.name === 'AbortError'
          ? 'La verificación agotó el tiempo de espera'
          : 'No se pudo contactar al proveedor',
    };
  } finally {
    clearTimeout(timer);
  }
}
