import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';
import type { ScenePlan } from '../../contracts/src/index.js';

export type CaptureResult = {
  sceneId: string;
  video: string;
  screenshot: string;
  success: boolean;
  error?: string;
};

// Browser recording is intentionally lighter than delivery resolution. Chromium's
// real-time VP9 recorder otherwise drops visual updates on animation-heavy pages.
export const captureProfile = { width: 1280, height: 720, fps: 30 } as const;

export async function captureScenes(
  scenes: ScenePlan[],
  allowedOrigin: string,
  output: string,
): Promise<CaptureResult[]> {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
  const context = await browser.newContext({
    viewport: { width: captureProfile.width, height: captureProfile.height },
    recordVideo: {
      dir: output,
      size: { width: captureProfile.width, height: captureProfile.height },
      fps: captureProfile.fps,
    },
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  await page.bringToFront();
  const video = page.video();
  const results: CaptureResult[] = [];
  const firstUrl = new URL(scenes[0]?.startUrl ?? '/', allowedOrigin).href;

  try {
    for (const [index, scene] of scenes.entries()) {
      const screenshot = path.join(output, `${scene.id}.png`);
      try {
        const target = new URL(scene.startUrl, allowedOrigin);
        if (target.origin !== allowedOrigin)
          throw new Error('Scene attempted navigation outside the authorized origin');

        // Keep one browser/page/video session. Repeated base URLs are continuity hints, not reloads.
        const current = page.url();
        const explicitDifferentRoute = target.href !== firstUrl && current !== target.href;
        if (index === 0 || current === 'about:blank' || explicitDifferentRoute) {
          await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(450);
        }

        for (const action of scene.actions) {
          if (action.type === 'hold') {
            await page.waitForTimeout(action.durationMs);
            continue;
          }
          const locator = resolveLocator(page, action.locator);
          if (action.type === 'click') {
            await locator.hover({ timeout: 10_000 });
            await page.waitForTimeout(220);
            await locator.click({ timeout: 10_000 });
            await page.waitForTimeout(380);
          }
          if (action.type === 'hover') {
            await locator.hover({ timeout: 10_000 });
            await page.waitForTimeout(350);
          }
          if (action.type === 'fill') {
            await locator.fill(action.value, { timeout: 10_000 });
            await page.waitForTimeout(300);
          }
          if (action.type === 'waitForVisible')
            await locator.waitFor({ state: 'visible', timeout: action.timeoutMs });
        }
        await page.screenshot({ path: screenshot });
        results.push({ sceneId: scene.id, video: '', screenshot, success: true });
      } catch (error) {
        results.push({
          sceneId: scene.id,
          video: '',
          screenshot,
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } finally {
    await context.close().catch(() => undefined);
  }

  if (!video) {
    await browser.close();
    throw new Error('Playwright did not create a recording');
  }
  const videoPath = path.join(output, 'continuous-session.webm');
  try {
    await video.saveAs(videoPath);
    await video.delete();
  } finally {
    await browser.close();
  }
  return results.map((result) => ({ ...result, video: result.success ? videoPath : '' }));
}

function resolveLocator(
  page: Page,
  locator: { strategy: string; value: string; name?: string | undefined },
): Locator {
  if (locator.strategy === 'testId') return page.getByTestId(locator.value);
  if (locator.strategy === 'text') return page.getByText(locator.value, { exact: true }).first();
  if (locator.strategy === 'label') return page.getByLabel(locator.value, { exact: true });
  if (locator.strategy === 'role')
    return page.getByRole(locator.value as never, locator.name ? { name: locator.name } : {});
  return page.locator(locator.value).first();
}
