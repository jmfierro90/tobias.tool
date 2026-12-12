import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const destination = path.resolve('apps/desktop/runtime-browsers');
await mkdir(destination, { recursive: true });

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function run(script, args = [], env = process.env) {
  const child = spawn(process.execPath, [script, ...args], {
    stdio: 'inherit',
    windowsHide: true,
    env,
  });
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (code !== 0) process.exit(Number(code) || 1);
}

const electronBinary = path.resolve(
  'node_modules/electron/dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron',
);
if (!(await exists(electronBinary))) {
  console.log('Descargando el runtime de Electron…');
  await run(path.resolve('node_modules/electron/install.js'));
}

const chromiumMarker = path.join(destination, '.prepared');
if (!(await exists(chromiumMarker))) {
  console.log('Descargando Chromium para las capturas…');
  await run(path.resolve('node_modules/playwright/cli.js'), ['install', 'chromium'], {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: destination,
  });
  await import('node:fs/promises').then(({ writeFile }) => writeFile(chromiumMarker, 'ok\n'));
}
