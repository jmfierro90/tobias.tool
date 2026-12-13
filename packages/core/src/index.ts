import { access, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import {
  PipelineStage,
  type PipelineStage as Stage,
  type Storyboard,
} from '../../contracts/src/index.js';
import { analyzeRepository, assertSafeRoot } from '../../repository-analyzer/src/index.js';
import { exploreApplication } from '../../browser-explorer/src/index.js';
import { directShowcase } from '../../ai-engine/src/index.js';
import { captureScenes } from '../../capture-engine/src/index.js';
import { mediaToolPaths, probe, renderTrailer } from '../../render-engine/src/index.js';

export type ProgressEvent = { stage: Stage; message: string; timestamp: string };
export type GenerateOptions = {
  url: string;
  repo: string;
  output: string;
  provider: string;
  model: string;
  targetDurationSeconds: number;
  autoApprove: boolean;
  revisionPrompt?: string;
  previousStoryboard?: unknown;
  requestApproval?: () => Promise<Storyboard | false>;
};
export async function runPipeline(
  options: GenerateOptions,
  onProgress: (event: ProgressEvent) => void = () => undefined,
) {
  const output = path.resolve(options.output);
  await mkdir(output, { recursive: true });
  let stage: Stage = 'IDLE';
  const emit = async (next: Stage, message: string) => {
    stage = PipelineStage.parse(next);
    const event = { stage, message, timestamp: new Date().toISOString() };
    onProgress(event);
    await writeJson(path.join(output, 'execution-state.json'), event);
  };
  try {
    await emit('VALIDATING_INPUT', 'Validating authorized inputs');
    const repo = await assertSafeRoot(options.repo);
    const app = new URL(options.url);
    if (!['http:', 'https:'].includes(app.protocol))
      throw new Error('Application URL must use HTTP(S)');
    await emit('ANALYZING_REPOSITORY', 'Collecting safe, targeted source evidence');
    const profile = await analyzeRepository(repo);
    await writeJson(path.join(output, 'analysis/product-profile.json'), profile);
    await emit('EXPLORING_APPLICATION', 'Inspecting the live application');
    const application = await exploreApplication(app.href, path.join(output, 'analysis'));
    await writeJson(path.join(output, 'analysis/application-map.json'), application);
    await emit(
      'GENERATING_STORYBOARD',
      options.revisionPrompt
        ? `Revising direction with ${options.provider}`
        : `Directing with ${options.provider}`,
    );
    let storyboard = await directShowcase({
      profile,
      application,
      provider: options.provider,
      model: options.model,
      targetDurationSeconds: options.targetDurationSeconds,
      ...(options.revisionPrompt ? { revisionPrompt: options.revisionPrompt } : {}),
      ...(options.previousStoryboard !== undefined
        ? { previousStoryboard: options.previousStoryboard }
        : {}),
    });
    await writeJson(path.join(output, 'direction/storyboard.json'), storyboard);
    if (!options.autoApprove) {
      await emit(
        'AWAITING_APPROVAL',
        'Storyboard ready for review. Explicit approval is required before browser actions.',
      );
      if (!options.requestApproval)
        return { status: 'PARTIALLY_COMPLETED' as const, outputDirectory: output, stage };
      const approved = await options.requestApproval();
      if (!approved) {
        await emit('CANCELLED', 'The storyboard was not approved.');
        return { status: 'CANCELLED' as const, outputDirectory: output, stage };
      }
      storyboard = approved;
      await writeJson(path.join(output, 'direction/storyboard.json'), storyboard);
    }
    await emit('CAPTURING', 'Executing approved declarative scenes');
    const captures = await captureScenes(
      storyboard.scenes,
      app.origin,
      path.join(output, 'raw/recordings'),
    );
    await writeJson(path.join(output, 'reports/captures.json'), captures);
    await emit('RENDERING', 'Composing successful captures with FFmpeg');
    const render = await renderTrailer(
      captures,
      path.join(output, 'trailers'),
      storyboard.targetDurationSeconds,
    );
    await emit('VALIDATING_OUTPUT', 'Reading actual media metadata');
    const metadata = await probe(render.master);
    const failedScenes = captures.filter((capture) => !capture.success);
    const actualDurationSeconds = Number(
      (metadata.format as Record<string, unknown> | undefined)?.duration ?? 0,
    );
    const durationDeltaSeconds = actualDurationSeconds - storyboard.targetDurationSeconds;
    const minimumDurationSeconds = storyboard.targetDurationSeconds * 0.9;
    const maximumDurationSeconds = storyboard.targetDurationSeconds * 1.5;
    const qualityPassed =
      failedScenes.length === 0 &&
      Number.isFinite(actualDurationSeconds) &&
      actualDurationSeconds >= minimumDurationSeconds &&
      actualDurationSeconds <= maximumDurationSeconds;
    const manifest = {
      version: 1,
      generatedAt: new Date().toISOString(),
      title: profile.productName,
      assets: [
        {
          id: 'master-trailer',
          title: `${profile.productName} showcase`,
          description: storyboard.objective,
          type: 'video',
          relativePath: path.relative(output, render.master).replaceAll('\\', '/'),
          featured: true,
          metadata,
        },
      ],
    };
    await writeJson(path.join(output, 'manifest.json'), manifest);
    const qualityReport = {
      automated: true,
      humanReviewed: false,
      passed: qualityPassed,
      successfulScenes: captures.filter((c) => c.success).length,
      failedScenes,
      expectedDurationSeconds: storyboard.targetDurationSeconds,
      actualDurationSeconds,
      durationDeltaSeconds,
      acceptedDurationRangeSeconds: [minimumDurationSeconds, maximumDurationSeconds],
      mediaMetadata: metadata,
    };
    await writeJson(path.join(output, 'reports/quality-report.json'), qualityReport);
    if (!qualityPassed)
      throw new Error(
        failedScenes.length
          ? `${failedScenes.length} escena(s) no pudieron capturarse correctamente.`
          : `El video dura ${actualDurationSeconds.toFixed(1)} s, pero el objetivo era ${storyboard.targetDurationSeconds} s.`,
      );
    await emit('COMPLETED', 'Showcase package generated and validated');
    return { status: 'COMPLETED' as const, outputDirectory: output, stage };
  } catch (error) {
    await emit('FAILED', error instanceof Error ? error.message : String(error));
    throw error;
  }
}
async function writeJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2) + '\n');
}
export async function doctor() {
  type Check = { name: string; ok: boolean; required: boolean; detail: string };
  const commands: [string, string[], boolean][] = [
    ['node', ['--version'], true],
    ['pnpm', ['--version'], true],
    [mediaToolPaths.ffmpeg, ['-version'], true],
    [mediaToolPaths.ffprobe, ['-version'], true],
  ];
  const checks: Check[] = await Promise.all(
    commands.map(async ([name, args, required]) => {
      try {
        return {
          name,
          ok: true,
          required,
          detail: (await command(name, args)).split(/\r?\n/)[0] ?? 'available',
        };
      } catch {
        return { name, ok: false, required, detail: 'not found on PATH' };
      }
    }),
  );
  const configured = [
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GEMINI_API_KEY',
    'OPENROUTER_API_KEY',
  ].filter((name) => Boolean(process.env[name]));
  checks.push({
    name: 'AI provider',
    ok: configured.length > 0,
    required: false,
    detail: configured.length
      ? `${configured.length} environment credential(s) configured`
      : 'configure securely in Studio; mock director remains available',
  });
  try {
    await access(path.resolve('.'));
    checks.push({
      name: 'workspace',
      ok: true,
      required: true,
      detail: 'readable and writable check deferred to output creation',
    });
  } catch {
    checks.push({ name: 'workspace', ok: false, required: true, detail: 'unavailable' });
  }
  return checks;
}
function command(executable: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [...args], { shell: false, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => (out += String(d)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(String(code)))));
  });
}
