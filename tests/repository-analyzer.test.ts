import { describe, expect, it } from 'vitest';
import { analyzeRepository } from '../packages/repository-analyzer/src/index.js';
describe('repository analyzer', () =>
  it('analyzes this repository without sensitive paths', async () => {
    const profile = await analyzeRepository('.');
    expect(profile.productName).toBe('tobias-showcase-directoir');
    expect(profile.analyzedFiles).toBeGreaterThan(3);
    expect(profile.technologies).toContain('playwright');
    expect(profile.sourceEvidence.length).toBeGreaterThan(1);
    expect(profile.sourceEvidence.some((item) => item.file === 'package.json')).toBe(true);
    expect(profile.sourceEvidence.every((item) => item.excerpt.length <= 3000)).toBe(true);
  }));
