import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Page } from 'playwright';
import type { ApplicationMap } from '../../contracts/src/index.js';

type ElementEvidence = ApplicationMap['elements'][number];

export async function exploreApplication(
  url: string,
  output: string,
  directedRoutes: string[] = [],
): Promise<ApplicationMap> {
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol))
    throw new Error('Only HTTP(S) application URLs are allowed');
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const warnings: string[] = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'no-preference',
    });
    page.on('console', (message) => {
      if (message.type() === 'error') warnings.push(message.text().slice(0, 200));
    });
    const requestedRoutes = uniqueRoutes(target.pathname, directedRoutes).slice(0, 8);
    const elements: ElementEvidence[] = [];
    const discoveredRoutes = new Set<string>();
    let title = '';
    let screenshot = '';

    for (const [index, route] of requestedRoutes.entries()) {
      const routeUrl = new URL(route, target.origin);
      await inspectRoute(page, routeUrl, warnings);
      if (!title) title = await page.title();
      elements.push(...(await collectElements(page, route)));
      for (const href of await page
        .locator('a[href]')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node instanceof HTMLAnchorElement ? node.href : '')).filter(Boolean),
        )) {
        const linked = new URL(href);
        if (linked.origin === target.origin) discoveredRoutes.add(linked.pathname);
      }
      const fileName = index === 0 ? 'application.png' : `application-${safeRouteName(route)}.png`;
      const routeScreenshot = path.join(output, fileName);
      await page.screenshot({ path: routeScreenshot, fullPage: false });
      if (!screenshot) screenshot = routeScreenshot;
    }

    return {
      url: target.href,
      title,
      routes: [...new Set([...requestedRoutes, ...discoveredRoutes])].slice(0, 30),
      inspectedRoutes: requestedRoutes,
      elements: elements.slice(0, 320),
      screenshot,
      warnings,
    };
  } finally {
    await browser.close();
  }
}

async function inspectRoute(page: Page, url: URL, warnings: string[]) {
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page
    .waitForLoadState('networkidle', { timeout: 8_000 })
    .catch(() => warnings.push(`${url.pathname}: la red no quedó inactiva antes del análisis.`));
  await page.evaluate(() => document.fonts.ready);
}

async function collectElements(page: Page, route: string): Promise<ElementEvidence[]> {
  const elements = await page
    .locator('a,button,input,select,textarea,[role="button"],[data-testid]')
    .evaluateAll((nodes) =>
      nodes.slice(0, 40).map((node) => ({
        tag: node.tagName.toLowerCase(),
        text: (node.textContent ?? (node as HTMLInputElement).value ?? '').trim().slice(0, 160),
        role: node.getAttribute('role'),
        testId: node.getAttribute('data-testid'),
        href: node instanceof HTMLAnchorElement ? node.href : null,
      })),
    );
  return elements.map((element) => ({ route, ...element }));
}

function uniqueRoutes(initialRoute: string, directedRoutes: string[]) {
  return [...new Set([initialRoute || '/', ...directedRoutes])].filter((route) =>
    route.startsWith('/'),
  );
}

function safeRouteName(route: string) {
  return route.replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9_-]/g, '-') || 'home';
}
