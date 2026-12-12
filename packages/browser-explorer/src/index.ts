import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import type { ApplicationMap } from '../../contracts/src/index.js';

export async function exploreApplication(url: string, output: string): Promise<ApplicationMap> {
  const target = new URL(url);
  if (!['http:','https:'].includes(target.protocol)) throw new Error('Only HTTP(S) application URLs are allowed');
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const warnings: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    page.on('console', (message) => { if (message.type() === 'error') warnings.push(message.text().slice(0,200)); });
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => warnings.push('Network did not become idle before inspection.'));
    await page.evaluate(() => document.fonts.ready);
    const elements = await page.locator('a,button,input,select,textarea,[role="button"],[data-testid]').evaluateAll((nodes) => nodes.slice(0,100).map((node) => ({
      tag: node.tagName.toLowerCase(), text: (node.textContent ?? (node as HTMLInputElement).value ?? '').trim().slice(0,160),
      role: node.getAttribute('role'), testId: node.getAttribute('data-testid'), href: node instanceof HTMLAnchorElement ? node.href : null,
    })));
    const routes = [...new Set(elements.map((element) => element.href).filter((href): href is string => Boolean(href)).filter((href) => new URL(href).origin === target.origin).map((href) => new URL(href).pathname))].slice(0,30);
    const screenshot = path.join(output, 'application.png');
    await page.screenshot({ path: screenshot, fullPage: false });
    return { url: target.href, title: await page.title(), routes, elements, screenshot, warnings };
  } finally { await browser.close(); }
}
