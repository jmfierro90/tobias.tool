import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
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
): Promise<{ master: string; clips: string[] }> {
  const valid = captures.filter((capture) => capture.success);
  if (!valid.length) throw new Error('No successful captures are available to render');
  await mkdir(output, { recursive: true });
  const recordings = [...new Set(valid.map((capture) => capture.video))];
  const list = path.join(output, 'concat.txt');
  await writeFile(
    list,
    recordings.map((video) => `file '${video.replaceAll("'", "'\\''")}'`).join('\n'),
  );
  const master = path.join(output, 'tobias-showcase.mp4');
  await run(resolvedFfmpegPath, [
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    list,
    '-vf',
    'fps=30,scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1',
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
