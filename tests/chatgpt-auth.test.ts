import { beforeEach, describe, expect, it, vi } from 'vitest';
const vault = new Map<string, string>();
vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    constructor(
      _service: string,
      private key: string,
    ) {}
    async getPassword() {
      const value = vault.get(this.key);
      if (!value) throw new Error('missing');
      return value;
    }
    async setPassword(value: string) {
      vault.set(this.key, value);
    }
    async deletePassword() {
      vault.delete(this.key);
    }
  },
}));
import {
  chatGPTScopes,
  chatGPTStatus,
  describeChatGPTFailure,
  readChatGPTStream,
  startChatGPTSignIn,
} from '../packages/chatgpt-auth/src/index.js';
describe('ChatGPT local authorization', () => {
  it('keeps the requested sharing scopes when OAuth omits an unchanged scope response', () => {
    expect(chatGPTScopes()).toContain('chatgpt.tokens.use.direct');
    expect(chatGPTScopes('openid profile')).toEqual(['openid', 'profile']);
  });
  beforeEach(() => vault.clear());
  it('creates a dynamic PKCE authorization request without an API key', async () => {
    const url = new URL(await startChatGPTSignIn('http://127.0.0.1:4174'));
    expect(url.origin + url.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
    expect(url.searchParams.get('client_id')).toBe('dynamic_agent_client');
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4174/api/chatgpt/callback');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('scope')).toContain('chatgpt.tokens.use.direct');
    expect(url.searchParams.get('ext_agent_host_id')).toMatch(/^urn:uuid:/);
    expect(url.searchParams.has('client_secret')).toBe(false);
  });
  it('reports a disconnected state without exposing credentials', async () =>
    expect(await chatGPTStatus()).toEqual({ connected: false, sharing: false }));
  it('parses CRLF streaming events and recognizes completion', async () => {
    const body = [
      'data: {"type":"response.output_text.delta","delta":"{\\"ok\\":true}"}',
      '',
      'data: {"type":"response.completed"}',
      '',
    ].join('\r\n');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    });
    await expect(readChatGPTStream(stream)).resolves.toBe('{"ok":true}');
  });
  it('explains quota and rate limit failures with recovery guidance', () => {
    expect(describeChatGPTFailure('insufficient_quota', '')).toContain('saldo o facturación');
    expect(describeChatGPTFailure('insufficient_quota', '', 429)).toContain('saldo o facturación');
    expect(describeChatGPTFailure('', '', 429)).toContain('límite de solicitudes');
    expect(describeChatGPTFailure('model_not_found', '')).toContain('otro modelo');
  });
});
