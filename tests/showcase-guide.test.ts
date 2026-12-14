import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initializeShowcaseGuide, validateShowcaseGuide } from '../packages/core/src/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('showcase guide initialization', () => {
  it('installs a valid guide, schema and agent skill without overwriting them', async () => {
    const repository = await mkdtemp(path.join(tmpdir(), 'tobias-guide-'));
    temporaryDirectories.push(repository);
    const first = await initializeShowcaseGuide(repository);
    const second = await initializeShowcaseGuide(repository);
    const validation = await validateShowcaseGuide(repository);

    expect(first.created).toContain(path.join('.tobias', 'showcase.json'));
    expect(second.preserved).toContain(path.join('.tobias', 'showcase.json'));
    expect(validation.guide.highlights).toHaveLength(1);
    expect(
      await readFile(path.join(repository, '.agents/skills/tobias-showcase/SKILL.md'), 'utf8'),
    ).toContain('name: tobias-showcase');
  });
});
