import { lstat, readFile, realpath, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { ProductProfile } from '../../contracts/src/index.js';

const excluded = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'output',
  '.env',
  '.next',
  'coverage',
]);
const sensitive =
  /(^|[._-])(secret|credential|private|certificate|token|key)([._-]|$)|\.pem$|\.p12$/i;
const useful = /\.(md|json|tsx?|jsx?|css|html|vue|svelte)$/i;

export async function assertSafeRoot(input: string): Promise<string> {
  const root = await realpath(path.resolve(input));
  if (!(await lstat(root)).isDirectory()) throw new Error('Repository path is not a directory');
  return root;
}

export async function analyzeRepository(input: string): Promise<ProductProfile> {
  const root = await assertSafeRoot(input);
  const files: string[] = [];
  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (excluded.has(entry.name) || sensitive.test(entry.name) || entry.isSymbolicLink())
        continue;
      const absolute = path.join(directory, entry.name);
      const resolved = path.resolve(absolute);
      if (!resolved.startsWith(root + path.sep) && resolved !== root) continue;
      if (entry.isFile() && useful.test(entry.name) && files.length < 500) files.push(absolute);
    }
    for (const entry of entries) {
      if (
        files.length >= 500 ||
        excluded.has(entry.name) ||
        sensitive.test(entry.name) ||
        entry.isSymbolicLink() ||
        !entry.isDirectory()
      )
        continue;
      const absolute = path.join(directory, entry.name);
      const resolved = path.resolve(absolute);
      if (resolved.startsWith(root + path.sep)) await walk(absolute);
    }
  }
  await walk(root);
  const prioritized = files.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).slice(0, 80);
  const documents = await Promise.all(
    prioritized.map(async (file) => ({
      file: path.relative(root, file).replaceAll('\\', '/'),
      text: (await readFile(file, 'utf8')).slice(0, 20_000),
    })),
  );
  const combined = documents.map((d) => d.text).join('\n');
  const manifest = documents.find((d) => d.file === 'package.json');
  const readme = documents.find((d) => /^readme\.md$/i.test(d.file));
  let packageData: {
    name?: string;
    description?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  } = {};
  try {
    packageData = manifest ? JSON.parse(manifest.text) : {};
  } catch {
    /* untrusted invalid JSON */
  }
  const dependencies = { ...packageData.dependencies, ...packageData.devDependencies };
  const technologies = Object.keys(dependencies).filter((name) =>
    [
      'react',
      'vue',
      'svelte',
      'next',
      'vite',
      'fastify',
      'express',
      'three',
      'framer-motion',
      'playwright',
    ].some((hint) => name.includes(hint)),
  );
  const featureHints = [
    'dashboard',
    'animation',
    'search',
    'editor',
    'upload',
    'chart',
    'canvas',
    'authentication',
    'notification',
    'drag',
    'workflow',
  ];
  const implementedFeatures = featureHints
    .filter((hint) => combined.toLowerCase().includes(hint))
    .slice(0, 10)
    .map((hint) => ({
      name: hint[0]!.toUpperCase() + hint.slice(1),
      evidence: documents
        .filter((d) => d.text.toLowerCase().includes(hint))
        .slice(0, 3)
        .map((d) => d.file),
      confidence: 0.65,
    }));
  const evidenceDocuments = [manifest, readme, ...documents]
    .filter((document): document is NonNullable<typeof document> => Boolean(document))
    .filter(
      (document, index, collection) =>
        collection.findIndex((candidate) => candidate.file === document.file) === index,
    )
    .slice(0, 16);
  return {
    productName: packageData.name ?? path.basename(root),
    description:
      packageData.description ??
      readme?.text
        .split('\n')
        .find((line) => line.trim() && !line.startsWith('#'))
        ?.trim() ??
      'No description discovered',
    audience: ['developers', 'product viewers'],
    technologies,
    implementedFeatures,
    limitations: ['Static repository evidence must be verified in the running application.'],
    analyzedFiles: documents.length,
    sourceEvidence: evidenceDocuments.map((document) => ({
      file: document.file,
      excerpt: document.text.slice(0, 3000),
    })),
  };
}

function rank(file: string): number {
  const normalized = file.replaceAll('\\', '/').toLowerCase();
  if (normalized === 'readme.md' || normalized.endsWith('/readme.md')) return 0;
  if (normalized === 'package.json' || normalized.endsWith('/package.json')) return 1;
  if (normalized.includes('/docs/')) return 2;
  if (/route|page|component|test/.test(normalized)) return 3;
  return 4;
}
