import { beforeEach, describe, expect, it, vi } from 'vitest';

const vault = new Map<string, string>();
vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    constructor(_service: string, private key: string) {}
    async getPassword() { const value = vault.get(this.key); if (!value) throw new Error('missing'); return value; }
    async setPassword(value: string) { vault.set(this.key, value); }
    async deletePassword() { return vault.delete(this.key); }
  },
}));

import { completeGitHubAppConnection, githubStatus, startGitHubAppConnection } from '../packages/github-auth/src/index.js';

describe('GitHub App authorization', () => {
  beforeEach(() => {
    vault.clear();
    process.env.TOBIAS_GITHUB_BROKER_URL = 'https://auth.tobias.test/';
    vi.restoreAllMocks();
  });

  it('starts an installation with a local callback and PKCE challenge', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ state: 'state-1', authorizationUrl: 'https://github.com/apps/tobias/installations/new?state=state-1' }) }));
    const result = await startGitHubAppConnection('http://127.0.0.1:4174/api/github/callback');
    expect(result.authorizationUrl).toContain('github.com/apps/');
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body));
    expect(body.callbackUrl).toBe('http://127.0.0.1:4174/api/github/callback');
    expect(body.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('exchanges the callback and reports the installed account', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ state: 'state-1', authorizationUrl: 'https://github.com/install' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ connectionToken: 'session-secret' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ connected: true, login: 'octocat', repositorySelection: 'selected' }) }));
    await startGitHubAppConnection('http://localhost:4174/api/github/callback');
    await completeGitHubAppConnection({ state: 'state-1', code: 'one-time-code' });
    await expect(githubStatus()).resolves.toMatchObject({ configured: true, connected: true, login: 'octocat' });
  });
});
