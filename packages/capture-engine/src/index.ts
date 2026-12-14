import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Locator, type Page } from 'playwright';
import type { ScenePlan } from '../../contracts/src/index.js';

export type CaptureResult = {
  sceneId: string;
  video: string;
  screenshot: string;
  success: boolean;
  startTimeMs?: number;
  endTimeMs?: number;
  targetDurationMs?: number;
  error?: string;
};

// Browser recording is intentionally lighter than delivery resolution. Chromium's
// real-time VP9 recorder otherwise drops visual updates on animation-heavy pages.
export const captureProfile = { width: 1280, height: 720, fps: 30 } as const;
export const interactionProfile = {
  navigationTimeoutMs: 8_000,
  networkSettleTimeoutMs: 2_500,
  animationSettleTimeoutMs: 6_000,
  visualStabilityTimeoutMs: 12_000,
  hoverPreviewMs: 500,
  postClickPauseMs: 900,
} as const;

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
  const recordingStartedAt = performance.now();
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
          await settlePage(page);
          await waitForLoadingIndicators(page);
        }

        const startTimeMs = performance.now() - recordingStartedAt;
        const deadline = performance.now() + scene.durationMs;
        for (const action of scene.actions) {
          if (action.type === 'hold') {
            const remaining = Math.max(0, deadline - performance.now());
            await page.waitForTimeout(Math.min(action.durationMs, remaining, 3_000));
            continue;
          }
          const locator = resolveLocator(page, action.locator);
          if (action.type === 'click') {
            await requireVisualStability(page, `antes de hacer clic en ${action.locator.value}`);
            await locator.hover({ timeout: 10_000 });
            await requireVisualStability(page, `al enfocar ${action.locator.value}`);
            await page.waitForTimeout(interactionProfile.hoverPreviewMs);
            const href = await locator.getAttribute('href').catch(() => null);
            const expectedUrl = href ? new URL(href, page.url()).href : null;
            await locator.click({ timeout: 10_000 });
            if (expectedUrl && new URL(expectedUrl).origin === allowedOrigin)
              await page
                .waitForURL(expectedUrl, {
                  waitUntil: 'domcontentloaded',
                  timeout: interactionProfile.navigationTimeoutMs,
                })
                .catch(() => undefined);
            await settlePage(page);
            await page.waitForTimeout(interactionProfile.postClickPauseMs);
          }
          if (action.type === 'hover') {
            await requireVisualStability(page, `antes de enfocar ${action.locator.value}`);
            await locator.hover({ timeout: 10_000 });
            await requireVisualStability(page, `después de enfocar ${action.locator.value}`);
          }
          if (action.type === 'fill') {
            await requireVisualStability(page, `antes de completar ${action.locator.value}`);
            await locator.fill(action.value, { timeout: 10_000 });
            await requireVisualStability(page, `después de completar ${action.locator.value}`);
          }
          if (action.type === 'waitForVisible') {
            await locator.waitFor({ state: 'visible', timeout: action.timeoutMs });
            await requireVisualStability(page, `al mostrar ${action.locator.value}`);
          }
        }
        const remaining = deadline - performance.now();
        if (remaining > 0) await page.waitForTimeout(remaining);
        const endTimeMs = performance.now() - recordingStartedAt;
        await page.screenshot({ path: screenshot });
        results.push({
          sceneId: scene.id,
          video: '',
          screenshot,
          success: true,
          startTimeMs,
          endTimeMs,
          targetDurationMs: scene.durationMs,
        });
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

async function settlePage(page: Page) {
  await page
    .waitForLoadState('networkidle', { timeout: interactionProfile.networkSettleTimeoutMs })
    .catch(() => undefined);
  await requireVisualStability(page, 'al preparar la página');
}

async function waitForLoadingIndicators(page: Page) {
  const indicator = page.getByText(/^(loading|cargando)(\s|\.|…|$)/i).first();
  if (await indicator.isVisible().catch(() => false))
    await indicator.waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => undefined);
}

async function requireVisualStability(page: Page, context: string) {
  const stable = await waitForVisualStability(page);
  if (!stable)
    throw new Error(
      `La interfaz no se estabilizó ${context} después de ${interactionProfile.visualStabilityTimeoutMs / 1000} s.`,
    );
}

async function waitForVisualStability(page: Page) {
  const startedAt = performance.now();
  let previous = '';
  let consecutive = 0;
  while (performance.now() - startedAt < interactionProfile.visualStabilityTimeoutMs) {
    await page.waitForTimeout(200);
    const state = await page.evaluate(() => {
      const animations = document.getAnimations();
      const finiteAnimations = animations.filter((animation) => {
        if (animation.playState !== 'running') return false;
        return animation.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY;
      }).length;
      const infiniteTargets = new Set(
        animations
          .filter(
            (animation) =>
              animation.playState === 'running' &&
              animation.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
          )
          .map((animation) => (animation.effect as KeyframeEffect | null)?.target)
          .filter(Boolean),
      );
      const elements = Array.from(document.querySelectorAll('body *'))
        .slice(0, 200)
        .filter((element) => !infiniteTargets.has(element))
        .map((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return [
            Math.round(rect.x),
            Math.round(rect.y),
            Math.round(rect.width),
            Math.round(rect.height),
            style.opacity,
            style.transform,
            style.visibility,
          ].join(':');
        })
        .join('|');
      return { finiteAnimations, signature: elements };
    });
    const elapsed = performance.now() - startedAt;
    if (elapsed >= 800 && state.finiteAnimations === 0 && state.signature === previous)
      consecutive++;
    else consecutive = 0;
    if (consecutive >= 3) return true;
    previous = state.signature;
  }
  return false;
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
