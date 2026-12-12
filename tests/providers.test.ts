import { afterEach, describe, expect, it, vi } from 'vitest';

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
      return vault.delete(this.key);
    }
  },
}));

import {
  deleteCredential,
  getCredentialSource,
  getProvider,
  isProviderId,
  providers,
  saveCredential,
} from '../packages/providers/src/index.js';

describe('provider registry', () => {
  afterEach(() => {
    delete process.env.OPENROUTER_API_KEY;
    vault.clear();
  });

  it('contains unique supported providers', () =>
    expect(new Set(providers.map((provider) => provider.id)).size).toBe(providers.length));

  it('rejects arbitrary provider IDs', () => expect(isProviderId('evil-endpoint')).toBe(false));

  it('marks OpenRouter as the OAuth option', () =>
    expect(getProvider('openrouter').auth).toBe('oauth'));

  it('deletes an OpenRouter vault credential and reports it disconnected', async () => {
    await saveCredential('openrouter', 'test-only-key');
    expect(await getCredentialSource('openrouter')).toBe('vault');
    await deleteCredential('openrouter');
    expect(await getCredentialSource('openrouter')).toBeNull();
  });

  it('identifies environment credentials and refuses to pretend they were deleted', async () => {
    process.env.OPENROUTER_API_KEY = 'test-only';
    expect(await getCredentialSource('openrouter')).toBe('environment');
    await expect(deleteCredential('openrouter')).rejects.toThrow('OPENROUTER_API_KEY');
  });
});
