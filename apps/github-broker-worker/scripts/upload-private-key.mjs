import { createPrivateKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';

const source = process.argv.slice(2).find((argument) => argument !== '--');
if (!source) throw new Error('Uso: pnpm cloudflare:key <ruta-al-pem-descargado-de-github>');
const pem = await readFile(path.resolve(source), 'utf8');
const pkcs8 = createPrivateKey(pem).export({ type: 'pkcs8', format: 'pem' });
const wrangler = path.resolve('node_modules', 'wrangler', 'bin', 'wrangler.js');
const child = spawn(process.execPath, [wrangler, 'secret', 'put', 'GITHUB_PRIVATE_KEY', '--config', 'apps/github-broker-worker/wrangler.jsonc'], {
  stdio: ['pipe', 'inherit', 'inherit'],
  windowsHide: true,
});
child.stdin.end(pkcs8);
const code = await new Promise((resolve, reject) => {
  child.on('error', reject);
  child.on('close', resolve);
});
if (code !== 0) process.exitCode = Number(code || 1);
