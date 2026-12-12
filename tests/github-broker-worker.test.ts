import { describe, expect, it } from 'vitest';
import worker from '../apps/github-broker-worker/src/index.js';

const unusedEnv = {} as never;

describe('Cloudflare GitHub broker', () => {
  it('exposes a health endpoint without touching secrets or storage', async () => {
    const response = await worker.fetch(new Request('https://broker.test/health'), unusedEnv);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it('rejects callbacks that could exfiltrate the one-time authorization code', async () => {
    const response = await worker.fetch(
      new Request('https://broker.test/v1/github/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          callbackUrl: 'https://attacker.example/callback',
          codeChallenge: 'x'.repeat(43),
        }),
      }),
      unusedEnv,
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'El callback debe pertenecer a la aplicación local',
    });
  });
});
