import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { CaptureResult } from '../../capture-engine/src/index.js';

const require = createRequire(import.meta.url);
const ffmpegPath = require('ffmpeg-static') as string | null;
const ffprobePath = (require('ffprobe-static') as { path: string }).path;

if (!ffmpegPath || !ffprobePath) {
  throw new Error('Los binarios multimedia incluidos no están disponibles para esta plataforma');
}

const resolvedFfmpegPath: string = ffmpegPath;
export const mediaToolPaths = { ffmpeg: resolvedFfmpegPath, ffprobe: ffprobePath } as const;

export async function renderTrailer(
  captures: CaptureResult[],
  output: string,
  targetDurationSeconds: number,
): Promise<{ master: string; clips: string[] }> {
  const valid = captures.filter((capture) => capture.success);
  if (!valid.length) throw new Error('No successful captures are available to render');
  await mkdir(output, { recursive: true });
  const recordings = [...new Set(valid.map((capture) => capture.video))];
  const master = path.join(output, 'tobias-showcase.mp4');
  const timed = valid.every(
    (capture) =>
      capture.startTimeMs !== undefined &&
      capture.endTimeMs !== undefined &&
      capture.targetDurationMs !== undefined,
  );
  const inputArgs = recordings.flatMap((recording) => ['-i', recording]);
  const filter = timed
    ? buildTimedFilter(valid, recordings, targetDurationSeconds)
    : `${recordings.map((_, index) => `[${index}:v]`).join('')}concat=n=${recordings.length}:v=1:a=0,fps=30,${deliveryScale()}[outv]`;
  await run(resolvedFfmpegPath, [
    '-y',
    ...inputArgs,
    '-filter_complex',
    filter,
    '-map',
    '[outv]',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '17',
    '-tune',
    'animation',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-an',
    master,
  ]);
  return { master, clips: recordings };
}

function buildTimedFilter(
  captures: CaptureResult[],
  recordings: string[],
  targetDurationSeconds: number,
) {
  const plannedTotalMs = captures.reduce((total, capture) => total + capture.targetDurationMs!, 0);
  const segments = captures.map((capture, index) => {
    const input = recordings.indexOf(capture.video);
    const start = capture.startTimeMs! / 1000;
    const end = capture.endTimeMs! / 1000;
    const actual = Math.max(0.001, end - start);
    const target = (capture.targetDurationMs! / plannedTotalMs) * targetDurationSeconds;
    const timing =
      actual > target
        ? `setpts=${(target / actual).toFixed(6)}*(PTS-STARTPTS)`
        : `setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${(target - actual).toFixed(3)}`;
    return `[${input}:v]trim=start=${start.toFixed(3)}:end=${end.toFixed(3)},${timing},fps=30,${deliveryScale()}[scene${index}]`;
  });
  return `${segments.join(';')};${captures.map((_, index) => `[scene${index}]`).join('')}concat=n=${captures.length}:v=1:a=0[outv]`;
}

function deliveryScale() {
  return 'scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1';
}
export async function probe(file: string): Promise<Record<string, unknown>> {
  const output = await run(ffprobePath, [
    '-v',
    'error',
    '-show_entries',
    'format=duration,size:stream=width,height,r_frame_rate,codec_name',
    '-of',
    'json',
    file,
  ]);
  return JSON.parse(output);
}
function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (data) => (stdout += String(data)));
    child.stderr.on('data', (data) => (stderr += String(data)));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve(stdout)
        : reject(new Error(`${command} failed (${code}): ${stderr.slice(-2000)}`)),
    );
  });
}
