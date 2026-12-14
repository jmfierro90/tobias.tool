import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  ApplicationMap,
  ProductProfile,
  ShowcaseGuide,
  Storyboard,
  type Storyboard as StoryboardData,
} from '../../../packages/contracts/src/index.js';
import {
  deleteCredential,
  getCredential,
  getCredentialSource,
  isProviderId,
  listProviderModels,
  providers,
  saveCredential,
  testCredential,
} from '../../../packages/providers/src/index.js';
import {
  runPipeline,
  type GuideReference,
  type ProgressEvent,
} from '../../../packages/core/src/index.js';
import {
  directShowcase,
  formatStoryboardIssues,
  minimumSceneDurationMs,
} from '../../../packages/ai-engine/src/index.js';
import {
  chatGPTStatus,
  completeChatGPTSignIn,
  disconnectChatGPT,
  listChatGPTModels,
  startChatGPTSignIn,
} from '../../../packages/chatgpt-auth/src/index.js';
import {
  completeGitHubAppConnection,
  disconnectGitHub,
  githubRepositories,
  githubStatus,
  githubToken,
  startGitHubAppConnection,
} from '../../../packages/github-auth/src/index.js';

// OAuth codes and API keys must never appear in local request logs.
const app = Fastify({ logger: false, bodyLimit: 128_000 });
const port = z.coerce
  .number()
  .int()
  .min(1024)
  .max(65_535)
  .catch(4174)
  .parse(process.env.TOBIAS_STUDIO_PORT);
const origin = `http://127.0.0.1:${port}`;
const dataRoot = path.resolve(process.env.TOBIAS_DATA_DIR || '.');
const settingsFile = path.join(dataRoot, 'settings.json');
const SettingsSchema = z.object({
  profileName: z.string().trim().min(1).max(80).default('Mi espacio'),
  defaultWorkspace: z.string().min(1).max(2000).default(path.resolve('.')),
});
type LocalSettings = z.infer<typeof SettingsSchema>;

async function localSettings(): Promise<LocalSettings> {
  try {
    return SettingsSchema.parse(JSON.parse(await readFile(settingsFile, 'utf8')));
  } catch {
    return SettingsSchema.parse({});
  }
}
const pending = new Map<string, { verifier: string; createdAt: number }>();
type RunRequest = {
  url: string;
  repo?: string | undefined;
  repositoryUrl?: string | undefined;
  provider: 'mock' | 'chatgpt' | 'openrouter' | 'openai' | 'anthropic' | 'google';
  model: string;
  targetDurationSeconds?: number | undefined;
};
type RepositoryReference = {
  label: string;
  source: 'local' | 'remote';
  branch?: string;
  commit?: string;
};
type RunJob = {
  id: string;
  stage: string;
  message: string;
  output: string;
  events: ProgressEvent[];
  startedAt: string;
  updatedAt: string;
  error?: string;
  approval?: { resolve: (approved: StoryboardData | false) => void };
  result?: { status: string; outputDirectory: string; stage: string };
  input: RunRequest;
  parentId?: string;
  revisionPrompt?: string;
  guideReference?: GuideReference;
  repositoryReference?: RepositoryReference;
};
const jobs = new Map<string, RunJob>();

app.addHook('onRequest', async (request, reply) => {
  if (request.headers.origin && request.headers.origin !== origin) {
    return reply.code(403).send({ error: 'Origin not allowed' });
  }
  if (request.url.startsWith('/api/'))
    reply.header('Cache-Control', 'no-store, max-age=0').header('Pragma', 'no-cache');
});
app.get('/api/providers', async () =>
  Promise.all(
    providers.map(async (provider) => {
      const source = await getCredentialSource(provider.id);
      return { ...provider, connected: Boolean(source), source };
    }),
  ),
);
app.get('/api/config', async () => {
  const settings = await localSettings();
  return { workspace: settings.defaultWorkspace, profileName: settings.profileName, dataRoot };
});
app.get('/api/settings', async () => localSettings());
app.put('/api/settings', async (request, reply) => {
  const parsed = SettingsSchema.safeParse(request.body);
  if (!parsed.success)
    return reply
      .code(400)
      .send({ error: parsed.error.issues[0]?.message ?? 'Configuración inválida' });
  await mkdir(dataRoot, { recursive: true });
  const temporaryFile = `${settingsFile}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temporaryFile, `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8');
    await rename(temporaryFile, settingsFile);
  } finally {
    await rm(temporaryFile, { force: true }).catch(() => undefined);
  }
  const stored = await localSettings();
  if (
    stored.profileName !== parsed.data.profileName ||
    stored.defaultWorkspace !== parsed.data.defaultWorkspace
  )
    return reply
      .code(500)
      .send({ error: 'La configuración no pudo verificarse después de guardarla' });
  return stored;
});
const managedReposRoot = path.join(dataRoot, 'workspace', 'repos');

function runCommand(
  executable: string,
  args: string[],
  options: { visible?: boolean; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {},
) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(executable, args, {
      shell: false,
      windowsHide: !options.visible,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: options.env ?? process.env,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('La operación agotó el tiempo de espera'));
    }, options.timeoutMs ?? 120_000);
    child.stdout.on('data', (data) => (stdout += String(data)));
    child.stderr.on('data', (data) => (stderr += String(data)));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || `${executable} finalizó con código ${code}`));
    });
  });
}

async function pickNativeDirectory(description: string, initialPath?: string) {
  if (process.platform !== 'win32')
    throw new Error('El selector nativo está disponible actualmente en Windows');
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
    `$dialog.Description = '${description}'`,
    '$dialog.ShowNewFolderButton = $false',
    'if ($env:TOBIAS_PICKER_START -and (Test-Path -LiteralPath $env:TOBIAS_PICKER_START)) { $dialog.SelectedPath = $env:TOBIAS_PICKER_START }',
    'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {',
    '  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '  Write-Output $dialog.SelectedPath',
    '}',
  ].join('; ');
  const selected = await runCommand('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
    visible: true,
    timeoutMs: 10 * 60_000,
    env: { ...process.env, ...(initialPath ? { TOBIAS_PICKER_START: initialPath } : {}) },
  });
  if (!selected) throw new Error('No se eligió ninguna carpeta');
  return path.resolve(selected);
}

app.post('/api/system/pick-directory', async (request, reply) => {
  const parsed = z.object({ initialPath: z.string().max(2000).optional() }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'La carpeta inicial no es válida' });
  try {
    return {
      path: await pickNativeDirectory(
        'Elegí la carpeta de proyectos predeterminada de tobIAs',
        parsed.data.initialPath,
      ),
    };
  } catch (error) {
    return reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post('/api/repositories/pick-local', async (_request, reply) => {
  try {
    return { path: await pickNativeDirectory('Elegí el repositorio que tobIAs puede analizar') };
  } catch (error) {
    return reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

const GitRepository = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'La URL Git debe usar HTTPS');

async function cloneRepository(url: string, token?: string | null) {
  await mkdir(managedReposRoot, { recursive: true });
  const name =
    new URL(url).pathname
      .split('/')
      .filter(Boolean)
      .at(-1)
      ?.replace(/\.git$/, '') || 'repo';
  const destination = path.join(
    managedReposRoot,
    `${name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 60)}-${randomBytes(4).toString('hex')}`,
  );
  try {
    const authenticatedGitHub = token && new URL(url).hostname.toLowerCase() === 'github.com';
    const auth = authenticatedGitHub
      ? Buffer.from(`x-access-token:${token}`).toString('base64')
      : null;
    await runCommand(
      'git',
      ['clone', '--depth', '1', '--filter=blob:none', '--', url, destination],
      {
        timeoutMs: 10 * 60_000,
        ...(auth
          ? {
              env: {
                ...process.env,
                GIT_CONFIG_COUNT: '1',
                GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
                GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${auth}`,
              },
            }
          : {}),
      },
    );
    return destination;
  } catch (error) {
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
}

async function prepareRepository(
  input: RunRequest,
  updateProgress: (event: ProgressEvent) => void,
) {
  if (input.repo) return input.repo;
  if (!input.repositoryUrl) throw new Error('No se pudo preparar el repositorio autorizado');
  updateProgress({
    stage: 'VALIDATING_INPUT',
    message: 'Preparando el repositorio autorizado para analizar código y documentación',
    timestamp: new Date().toISOString(),
  });
  return cloneRepository(input.repositoryUrl, await githubToken());
}

async function describeRepository(
  repository: string,
  input: RunRequest,
): Promise<RepositoryReference> {
  const reference: RepositoryReference = {
    label: input.repositoryUrl
      ? new URL(input.repositoryUrl).pathname.replace(/^\//, '').replace(/\.git$/, '')
      : repository,
    source: input.repositoryUrl ? 'remote' : 'local',
  };
  try {
    const [branch, commit] = await Promise.all([
      runCommand('git', ['-C', repository, 'rev-parse', '--abbrev-ref', 'HEAD']),
      runCommand('git', ['-C', repository, 'rev-parse', '--short=8', 'HEAD']),
    ]);
    return { ...reference, branch, commit };
  } catch {
    return reference;
  }
}

app.post('/api/repositories/clone', async (request, reply) => {
  const parsed = z.object({ url: GitRepository }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message });
  try {
    return { path: await cloneRepository(parsed.data.url, await githubToken()) };
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get('/api/repositories/github', async (_request, reply) => {
  try {
    return await githubRepositories();
  } catch (error) {
    return reply.code(401).send({ error: error instanceof Error ? error.message : String(error) });
  }
});
app.get('/api/github/status', async () => githubStatus());
app.get('/api/github/connect', async (_request, reply) => {
  try {
    const result = await startGitHubAppConnection(`${origin}/api/github/callback`);
    return reply.redirect(result.authorizationUrl);
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
  }
});
app.get('/api/github/callback', async (request, reply) => {
  try {
    await completeGitHubAppConnection(request.query);
    return reply.redirect('/?connected=github');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return reply.redirect(`/?githubError=${encodeURIComponent(message)}`);
  }
});
app.delete('/api/github/session', async () => {
  await disconnectGitHub();
  return { ok: true };
});
app.get('/api/chatgpt/status', async () => chatGPTStatus());
app.get('/api/chatgpt/connect', async (_request, reply) =>
  reply.redirect(await startChatGPTSignIn(origin)),
);
app.get('/api/chatgpt/callback', async (request, reply) => {
  try {
    await completeChatGPTSignIn(request.query);
    return reply.redirect('/?connected=chatgpt');
  } catch (error) {
    return reply.code(400).send(error instanceof Error ? error.message : String(error));
  }
});
app.delete('/api/chatgpt/session', async () => {
  await disconnectChatGPT();
  return { ok: true };
});
app.get('/api/chatgpt/models', async (request, reply) => {
  try {
    return await listChatGPTModels();
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
  }
});
app.get('/api/providers/:id/models', async (request, reply) => {
  const { id } = request.params as { id: string };
  if (!isProviderId(id)) return reply.code(404).send({ error: 'Proveedor desconocido' });
  try {
    return await listProviderModels(id);
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
  }
});
app.put('/api/providers/:id/credential', async (request, reply) => {
  const { id } = request.params as { id: string };
  if (!isProviderId(id)) return reply.code(404).send({ error: 'Proveedor desconocido' });
  const parsed = z.object({ apiKey: z.string().trim().min(10).max(500) }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Clave inválida' });
  const test = await testCredential(id, parsed.data.apiKey);
  if (!test.ok) return reply.code(400).send(test);
  await saveCredential(id, parsed.data.apiKey);
  return { ok: true, message: 'Credencial guardada en el almacén seguro del sistema' };
});
app.delete('/api/providers/:id/credential', async (request, reply) => {
  const { id } = request.params as { id: string };
  if (!isProviderId(id)) return reply.code(404).send({ error: 'Proveedor desconocido' });
  try {
    await deleteCredential(id);
    const source = await getCredentialSource(id);
    if (source)
      return reply
        .code(409)
        .send({ error: 'La conexión sigue activa y no pudo eliminarse', connected: true, source });
    return { ok: true, id, connected: false, source: null };
  } catch (error) {
    return reply
      .code(409)
      .send({ error: error instanceof Error ? error.message : 'No se pudo borrar la credencial' });
  }
});
app.post('/api/providers/:id/test', async (request, reply) => {
  const { id } = request.params as { id: string };
  if (!isProviderId(id)) return reply.code(404).send({ error: 'Proveedor desconocido' });
  const key = await getCredential(id);
  if (!key) return reply.code(400).send({ ok: false, message: 'No hay credencial configurada' });
  return testCredential(id, key);
});
app.get('/api/providers/openrouter/oauth/start', async (_request, reply) => {
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  pending.set(state, { verifier, createdAt: Date.now() });
  const callback = `${origin}/api/providers/openrouter/oauth/callback`;
  const url = new URL('https://openrouter.ai/auth');
  url.searchParams.set('callback_url', callback);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  return reply.redirect(url.href);
});
app.get('/api/providers/openrouter/oauth/callback', async (request, reply) => {
  const query = z.object({ code: z.string(), state: z.string() }).safeParse(request.query);
  if (!query.success) return reply.code(400).send('Callback OAuth inválido');
  const flow = pending.get(query.data.state);
  pending.delete(query.data.state);
  if (!flow || Date.now() - flow.createdAt > 10 * 60_000)
    return reply.code(400).send('La sesión OAuth expiró');
  const response = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      code: query.data.code,
      code_verifier: flow.verifier,
      code_challenge_method: 'S256',
    }),
  });
  const data = (await response.json()) as { key?: string; error?: unknown };
  if (!response.ok || !data.key)
    return reply.code(502).send('OpenRouter no pudo completar la conexión');
  await saveCredential('openrouter', data.key);
  return reply.redirect('/?connected=openrouter');
});

const RunInput = z
  .object({
    url: z
      .string()
      .url()
      .refine((value) => {
        try {
          return ['http:', 'https:'].includes(new URL(value).protocol);
        } catch {
          return false;
        }
      }, 'La URL debe usar HTTP(S)'),
    repo: z.string().min(1).max(2000).optional(),
    repositoryUrl: GitRepository.optional(),
    provider: z.union([
      z.literal('mock'),
      z.literal('chatgpt'),
      z.enum(['openrouter', 'openai', 'anthropic', 'google']),
    ]),
    model: z.string().min(1).max(200),
    targetDurationSeconds: z.number().int().min(5).max(120).optional(),
  })
  .refine((input) => Boolean(input.repo) !== Boolean(input.repositoryUrl), {
    message: 'Elegí una carpeta local o un repositorio remoto',
  });

async function persistJob(job: RunJob) {
  await mkdir(job.output, { recursive: true });
  await writeFile(
    path.join(job.output, 'composition.json'),
    JSON.stringify(
      {
        id: job.id,
        stage: job.stage,
        message: job.message,
        startedAt: job.startedAt,
        updatedAt: job.updatedAt,
        input: job.input,
        parentId: job.parentId,
        revisionPrompt: job.revisionPrompt,
        guideReference: job.guideReference,
        repositoryReference: job.repositoryReference,
        error: job.error,
      },
      null,
      2,
    ),
  );
}
app.post('/api/runs', async (request, reply) => {
  const parsed = RunInput.safeParse(request.body);
  if (!parsed.success) {
    const fieldNames: Record<string, string> = {
      url: 'URL de la aplicación',
      repo: 'Carpeta del repositorio',
      repositoryUrl: 'Repositorio remoto',
      provider: 'Director',
      model: 'Modelo',
    };
    const invalidFields = new Set(
      parsed.error.issues.map((issue) => String(issue.path[0] ?? 'repository')),
    );
    const guidance: Record<string, string> = {
      url: 'Ingresá una URL completa que comience con http:// o https://.',
      repo: 'Elegí una carpeta local que contenga el proyecto.',
      repositoryUrl: 'Elegí un repositorio o ingresá una URL Git HTTPS válida.',
      provider: 'Elegí una conexión disponible.',
      model: 'Elegí uno de los modelos disponibles.',
      repository: 'Elegí una sola fuente: carpeta local o repositorio remoto.',
    };
    const details = [...invalidFields].map(
      (field) =>
        `${fieldNames[field] ?? 'Repositorio'}: ${guidance[field] ?? 'Revisá este valor.'}`,
    );
    return reply.code(400).send({
      code: 'INVALID_RUN_INPUT',
      error: 'Hay datos de la composición que necesitan revisión.',
      details,
    });
  }
  if (parsed.data.provider === 'chatgpt' && !(await chatGPTStatus()).sharing)
    return reply
      .code(400)
      .send({ error: 'Conectá ChatGPT y autorizá el uso de tu plan antes de generar.' });
  if (
    parsed.data.provider !== 'mock' &&
    parsed.data.provider !== 'chatgpt' &&
    !(await getCredential(parsed.data.provider))
  )
    return reply.code(400).send({ error: 'Conectá el proveedor antes de generar.' });
  const id = randomBytes(12).toString('hex');
  const output = path.join(dataRoot, 'output', `studio-${id}`);
  const now = new Date().toISOString(),
    job: RunJob = {
      id,
      stage: 'IDLE',
      message: 'Preparando la ejecución',
      output,
      events: [],
      startedAt: now,
      updatedAt: now,
      input: parsed.data,
    };
  jobs.set(id, job);
  await persistJob(job);
  const updateProgress = (event: ProgressEvent) => {
    job.stage = event.stage;
    job.message = event.message;
    job.updatedAt = event.timestamp;
    job.events.push(event);
    if (event.guideReference) job.guideReference = event.guideReference;
    void persistJob(job);
  };
  void (async () => {
    const repo = await prepareRepository(parsed.data, updateProgress);
    job.repositoryReference = await describeRepository(repo, parsed.data);
    await persistJob(job);
    return runPipeline(
      {
        ...parsed.data,
        repo,
        output,
        autoApprove: false,
        requestApproval: () =>
          new Promise<StoryboardData | false>((resolve) => {
            job.approval = { resolve };
          }),
      },
      updateProgress,
    );
  })()
    .then((result) => {
      job.result = result;
      job.stage = result.stage;
      job.updatedAt = new Date().toISOString();
      job.message =
        result.status === 'COMPLETED'
          ? 'Showcase generado correctamente.'
          : 'Ejecución finalizada.';
    })
    .catch((error: unknown) => {
      job.stage = 'FAILED';
      job.error = error instanceof Error ? error.message : String(error);
      job.message = job.error;
      job.updatedAt = new Date().toISOString();
    });
  return reply.code(202).send({ id });
});

const compositionRoot = path.join(dataRoot, 'output');
const CompositionId = z.string().regex(/^[a-f0-9]{24}$/);

async function compositionSummaries() {
  const entries = await readdir(compositionRoot, { withFileTypes: true }).catch(() => []);
  const summaries = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && /^studio-[a-f0-9]{24}$/.test(entry.name))
      .map(async (entry) => {
        try {
          return JSON.parse(
            await readFile(path.join(compositionRoot, entry.name, 'composition.json'), 'utf8'),
          ) as Record<string, unknown>;
        } catch {
          return null;
        }
      }),
  );
  return summaries
    .filter((item): item is Record<string, unknown> => Boolean(item))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function archivedJob(id: string): Promise<RunJob | null> {
  try {
    const output = path.join(compositionRoot, `studio-${id}`);
    const saved = JSON.parse(await readFile(path.join(output, 'composition.json'), 'utf8')) as {
      stage: string;
      message: string;
      startedAt: string;
      updatedAt: string;
      input: RunRequest;
      parentId?: string;
      revisionPrompt?: string;
      guideReference?: GuideReference;
      repositoryReference?: RepositoryReference;
      error?: string;
    };
    return {
      id,
      output,
      stage: saved.stage,
      message: saved.message,
      startedAt: saved.startedAt,
      updatedAt: saved.updatedAt,
      input: saved.input,
      ...(saved.parentId ? { parentId: saved.parentId } : {}),
      ...(saved.revisionPrompt ? { revisionPrompt: saved.revisionPrompt } : {}),
      ...(saved.guideReference ? { guideReference: saved.guideReference } : {}),
      ...(saved.repositoryReference ? { repositoryReference: saved.repositoryReference } : {}),
      ...(saved.error ? { error: saved.error } : {}),
      events: [
        {
          stage: saved.stage as ProgressEvent['stage'],
          message: saved.message,
          timestamp: saved.updatedAt,
        },
      ],
    };
  } catch {
    return null;
  }
}

app.get('/api/compositions', async () => compositionSummaries());

app.delete('/api/compositions/:id', async (request, reply) => {
  const parsed = CompositionId.safeParse((request.params as { id: string }).id);
  if (!parsed.success) return reply.code(404).send({ error: 'Composición desconocida' });
  const active = jobs.get(parsed.data);
  if (active && !['COMPLETED', 'FAILED', 'CANCELLED'].includes(active.stage))
    return reply.code(409).send({ error: 'No se puede borrar una composición en ejecución' });
  jobs.delete(parsed.data);
  await rm(path.join(compositionRoot, `studio-${parsed.data}`), { recursive: true, force: true });
  return { ok: true };
});

app.post('/api/compositions/:id/revise', async (request, reply) => {
  const id = CompositionId.safeParse((request.params as { id: string }).id);
  const body = z.object({ prompt: z.string().trim().min(3).max(2000) }).safeParse(request.body);
  if (!id.success || !body.success)
    return reply.code(400).send({ error: 'Indicá cómo querés modificar la composición' });
  const sourceDir = path.join(compositionRoot, `studio-${id.data}`);
  try {
    const source = JSON.parse(await readFile(path.join(sourceDir, 'composition.json'), 'utf8')) as {
      input: RunRequest;
    };
    const previousStoryboard = JSON.parse(
      await readFile(path.join(sourceDir, 'direction/storyboard.json'), 'utf8'),
    ) as unknown;
    const newId = randomBytes(12).toString('hex');
    const output = path.join(compositionRoot, `studio-${newId}`);
    const now = new Date().toISOString();
    const job: RunJob = {
      id: newId,
      stage: 'IDLE',
      message: 'Preparando una nueva versión',
      output,
      events: [],
      startedAt: now,
      updatedAt: now,
      input: source.input,
      parentId: id.data,
      revisionPrompt: body.data.prompt,
    };
    jobs.set(newId, job);
    await persistJob(job);
    const updateProgress = (event: ProgressEvent) => {
      job.stage = event.stage;
      job.message = event.message;
      job.updatedAt = event.timestamp;
      job.events.push(event);
      if (event.guideReference) job.guideReference = event.guideReference;
      void persistJob(job);
    };
    void (async () => {
      const repo = await prepareRepository(source.input, updateProgress);
      job.repositoryReference = await describeRepository(repo, source.input);
      await persistJob(job);
      return runPipeline(
        {
          ...source.input,
          repo,
          output,
          autoApprove: false,
          revisionPrompt: body.data.prompt,
          previousStoryboard,
          requestApproval: () =>
            new Promise<StoryboardData | false>((resolve) => {
              job.approval = { resolve };
            }),
        },
        updateProgress,
      );
    })()
      .then((result) => {
        job.result = result;
        job.stage = result.stage;
        job.message =
          result.status === 'COMPLETED' ? 'Nueva versión lista.' : 'Revisión finalizada.';
        job.updatedAt = new Date().toISOString();
        void persistJob(job);
      })
      .catch((error: unknown) => {
        job.stage = 'FAILED';
        job.error = error instanceof Error ? error.message : String(error);
        job.message = job.error;
        job.updatedAt = new Date().toISOString();
        void persistJob(job);
      });
    return reply.code(202).send({ id: newId });
  } catch {
    return reply
      .code(404)
      .send({ error: 'No se encontraron los datos editables de esa composición' });
  }
});

app.get('/api/runs/current', async (_request, reply) => {
  const recent = [...jobs.values()].at(-1);
  if (!recent) return { id: null, stage: 'IDLE', message: 'No hay una ejecución activa' };
  return { id: recent.id, stage: recent.stage, message: recent.message };
});
app.get('/api/runs/:id', async (request, reply) => {
  const { id } = request.params as { id: string };
  const job = jobs.get(id) ?? (CompositionId.safeParse(id).success ? await archivedJob(id) : null);
  if (!job) return reply.code(404).send({ error: 'Ejecución no encontrada' });
  let storyboard: unknown;
  let manifest: unknown;
  let captureFailures: Array<{ sceneId: string; title: string; error: string }> = [];
  if (job.stage === 'AWAITING_APPROVAL') {
    try {
      storyboard = JSON.parse(
        await readFile(path.join(job.output, 'direction/storyboard.json'), 'utf8'),
      );
    } catch {
      /* still being flushed */
    }
  }
  if (job.stage === 'COMPLETED') {
    try {
      manifest = JSON.parse(await readFile(path.join(job.output, 'manifest.json'), 'utf8'));
    } catch {
      /* completion state is settling */
    }
  }
  if (job.stage === 'FAILED') {
    try {
      const captures = JSON.parse(
        await readFile(path.join(job.output, 'reports/captures.json'), 'utf8'),
      ) as Array<{ sceneId: string; success: boolean; error?: string }>;
      const savedStoryboard = Storyboard.parse(
        JSON.parse(await readFile(path.join(job.output, 'direction/storyboard.json'), 'utf8')),
      );
      captureFailures = captures
        .filter((capture) => !capture.success)
        .map((capture) => ({
          sceneId: capture.sceneId,
          title:
            savedStoryboard.scenes.find((scene) => scene.id === capture.sceneId)?.title ??
            capture.sceneId,
          error: capture.error ?? 'La escena no pudo capturarse.',
        }));
    } catch {
      /* a failure can happen before capture artifacts exist */
    }
  }
  return {
    id: job.id,
    stage: job.stage,
    message: job.message,
    startedAt: job.startedAt,
    updatedAt: job.updatedAt,
    events: job.events,
    error: job.error,
    guideReference: job.guideReference,
    repositoryReference: job.repositoryReference,
    captureFailures,
    storyboard,
    manifest,
  };
});
app.post('/api/runs/:id/redraft', async (request, reply) => {
  const { id } = request.params as { id: string };
  const job = jobs.get(id);
  if (!job) return reply.code(404).send({ error: 'Ejecución no encontrada' });
  if (!job.approval)
    return reply.code(409).send({ error: 'La propuesta ya no está disponible para editar' });
  const body = z
    .object({
      storyboard: Storyboard,
      instruction: z.string().trim().min(3).max(3000),
    })
    .safeParse(request.body);
  if (!body.success)
    return reply.code(400).send({
      error: body.error.issues.some((issue) => issue.path[0] === 'instruction')
        ? 'Describí qué querés cambiar en la propuesta.'
        : formatStoryboardIssues(
            body.error.issues.filter((issue) => issue.path[0] === 'storyboard'),
          ),
    });
  const previousMessage = job.message;
  job.message = 'Regenerando la propuesta con tu dirección…';
  job.updatedAt = new Date().toISOString();
  await persistJob(job);
  try {
    const [profile, application, guide] = await Promise.all([
      readFile(path.join(job.output, 'analysis/product-profile.json'), 'utf8').then((value) =>
        ProductProfile.parse(JSON.parse(value)),
      ),
      readFile(path.join(job.output, 'analysis/application-map.json'), 'utf8').then((value) =>
        ApplicationMap.parse(JSON.parse(value)),
      ),
      readFile(path.join(job.output, 'analysis/showcase-guide.json'), 'utf8')
        .then((value) => ShowcaseGuide.parse(JSON.parse(value)))
        .catch(() => null),
    ]);
    const storyboard = await directShowcase({
      profile,
      application,
      provider: job.input.provider,
      model: job.input.model,
      ...(guide ? { showcaseGuide: guide } : {}),
      previousStoryboard: body.data.storyboard,
      revisionPrompt: `Edit the existing executable storyboard according to this user direction: ${body.data.instruction}. Preserve every scene and action that the user did not ask to change. Rebuild any affected actions only from observed route-specific elements and the bounded action contract.`,
    });
    await writeFile(
      path.join(job.output, 'direction/storyboard.json'),
      `${JSON.stringify(storyboard, null, 2)}\n`,
      'utf8',
    );
    job.message = 'Propuesta actualizada. Revisá los cambios antes de aprobar.';
    job.updatedAt = new Date().toISOString();
    await persistJob(job);
    return { storyboard };
  } catch (error) {
    job.message = previousMessage;
    job.updatedAt = new Date().toISOString();
    await persistJob(job);
    return reply.code(400).send({
      error:
        error instanceof Error ? error.message : 'No se pudo regenerar la propuesta con ese cambio',
    });
  }
});
app.post('/api/runs/:id/approve', async (request, reply) => {
  const { id } = request.params as { id: string };
  const job = jobs.get(id);
  if (!job) return reply.code(404).send({ error: 'Ejecución no encontrada' });
  if (!job.approval)
    return reply.code(409).send({ error: 'La ejecución no está esperando aprobación' });
  const storyboard = Storyboard.safeParse(
    (request.body as { storyboard?: unknown } | undefined)?.storyboard,
  );
  if (!storyboard.success)
    return reply.code(400).send({ error: formatStoryboardIssues(storyboard.error.issues) });
  const shortScene = storyboard.data.scenes.find(
    (scene) => scene.durationMs < minimumSceneDurationMs(scene),
  );
  if (shortScene)
    return reply.code(400).send({
      error: `La escena “${shortScene.title}” necesita al menos ${(minimumSceneDurationMs(shortScene) / 1000).toFixed(1)} segundos para completar sus acciones.`,
    });
  const approval = job.approval;
  delete job.approval;
  approval.resolve(storyboard.data);
  return { ok: true };
});
app.post('/api/runs/:id/cancel', async (request, reply) => {
  const { id } = request.params as { id: string };
  const job = jobs.get(id);
  if (!job) return reply.code(404).send({ error: 'Ejecución no encontrada' });
  if (!job.approval)
    return reply.code(409).send({ error: 'Solo se puede cancelar en el punto de aprobación' });
  const approval = job.approval;
  delete job.approval;
  approval.resolve(false);
  return { ok: true };
});
app.get('/api/runs/:id/video', async (request, reply) => {
  const { id } = request.params as { id: string };
  const job = jobs.get(id) ?? (CompositionId.safeParse(id).success ? await archivedJob(id) : null);
  if (!job || job.stage !== 'COMPLETED')
    return reply.code(404).send({ error: 'Video no disponible' });
  const video = path.join(job.output, 'trailers/tobias-showcase.mp4');
  reply.type('video/mp4').header('Content-Disposition', 'inline; filename="tobias-showcase.mp4"');
  return reply.send(createReadStream(video));
});

await app.register(fastifyStatic, {
  root: path.resolve('apps/studio/dist'),
  setHeaders(response) {
    response.setHeader('Cache-Control', 'no-store, max-age=0');
  },
});
app.setNotFoundHandler((request, reply) =>
  request.url.startsWith('/api/')
    ? reply.code(404).send({ error: 'Not found' })
    : reply.sendFile('index.html'),
);
await app.listen({ host: '127.0.0.1', port });
console.log(`tobIAs Studio: ${origin}`);
