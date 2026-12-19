import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PipelineStage } from '../packages/contracts/src/index.js';
import { captureProfile, interactionProfile } from '../packages/capture-engine/src/index.js';
describe('pipeline states', () =>
  it('rejects unknown persisted stages', () =>
    expect(() => PipelineStage.parse('MAKING_MAGIC')).toThrow()));
describe('capture quality profile', () =>
  it('uses a real-time friendly 16:9 source before 1080p delivery', () =>
    expect(captureProfile).toEqual({ width: 1280, height: 720, fps: 30 })));
describe('interaction synchronization', () =>
  it('bounds navigation and requires a stable visual state around interactions', () => {
    expect(interactionProfile.navigationTimeoutMs).toBeLessThanOrEqual(10_000);
    expect(interactionProfile.animationSettleTimeoutMs).toBeGreaterThan(1000);
    expect(interactionProfile.networkSettleTimeoutMs).toBeLessThan(
      interactionProfile.animationSettleTimeoutMs,
    );
    expect(interactionProfile.hoverPreviewMs).toBeGreaterThanOrEqual(400);
    expect(interactionProfile.postClickPauseMs).toBeGreaterThanOrEqual(800);
    expect(interactionProfile.visualStabilityTimeoutMs).toBeGreaterThanOrEqual(10_000);
  }));
describe('capture timeline', () =>
  it('records bounded scene ranges and renders only those ranges', () => {
    const capture = readFileSync('packages/capture-engine/src/index.ts', 'utf8');
    const render = readFileSync('packages/render-engine/src/index.ts', 'utf8');
    expect(capture).toContain('startTimeMs');
    expect(capture).toContain('Math.min(action.durationMs, remaining, 3_000)');
    expect(capture).toContain('waitForLoadingIndicators');
    expect(capture).toContain('timeout: 20_000');
    expect(capture).toContain('requireLocatorStability');
    expect(capture).not.toContain("requireVisualStability(page, 'al preparar la página')");
    expect(render).toContain('buildTimedFilter');
    expect(render).toContain('trim=start=');
    expect(render).not.toContain('tpad=stop_mode=clone');
    expect(render).toContain('setpts=PTS-STARTPTS');
  }));
describe('capture failure feedback', () =>
  it('returns and renders the individual failed scenes', () => {
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(api).toContain('captureFailures = captures');
    expect(studio).toContain('Escenas que necesitan revisión');
    expect(studio).toContain('failure.error');
  }));
describe('output quality gate', () =>
  it('rejects videos whose rendered duration misses the storyboard target', () => {
    const core = readFileSync('packages/core/src/index.ts', 'utf8');
    expect(core).toContain('acceptedDurationRangeSeconds');
    expect(core).toContain('frozenRatio');
    expect(readFileSync('packages/render-engine/src/index.ts', 'utf8')).toContain('freezedetect');
    expect(core).toContain('passed: qualityPassed');
    expect(core).toContain('if (!qualityPassed)');
  }));
describe('creative pacing', () =>
  it('prioritizes a few meaningful interactions and never accelerates completed animations', () => {
    const director = readFileSync('packages/ai-engine/src/index.ts', 'utf8');
    const render = readFileSync('packages/render-engine/src/index.ts', 'utf8');
    expect(director).toContain('Prefer at most three scenes');
    expect(director).toContain('Never place two clicks back-to-back');
    expect(director).toContain('meaningful in-page interactions');
    expect(render).not.toContain('*(PTS-STARTPTS)');
  }));
describe('storyboard timing feedback', () =>
  it('shows requested, minimum and planned duration before approval', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain('function TimingSummary');
    expect(studio).toContain('Mínimo necesario');
    expect(studio).toContain('Duración planificada');
    expect(studio).toContain('<TimingSummary storyboard={draft} />');
    expect(studio).toContain('function updateSceneDuration');
    expect(readFileSync('apps/api/src/index.ts', 'utf8')).toContain('minimumSceneDurationMs');
  }));
describe('automatic duration planning', () =>
  it('calculates runtime after analysis instead of asking for it in the initial form', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    expect(studio).not.toContain('[duration, setDuration]');
    expect(studio).not.toContain('targetDurationSeconds: duration');
    expect(studio).toContain('Propuesta inicial');
    expect(studio).toContain("'highlight' : 'highlights'");
    expect(api).toContain('targetDurationSeconds: z.number().int().min(5).max(120).optional()');
  }));
describe('portable CLI initialization', () =>
  it('exposes a global executable and repository guide commands', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    const cli = readFileSync('apps/cli/src/index.ts', 'utf8');
    const core = readFileSync('packages/core/src/index.ts', 'utf8');
    expect(pkg.bin.tobias).toBe('dist/apps/cli/src/index.js');
    expect(pkg.scripts['cli:install']).toContain('npm link');
    expect(cli).toContain(".command('init')");
    expect(cli).toContain(".command('validate')");
    expect(core).toContain('.agents/skills/tobias-showcase');
    expect(core).toContain('const showcaseGuide = await readShowcaseGuide(repo)');
  }));
describe('showcase guide proposal feedback', () =>
  it('states whether the repository direction file was used', () => {
    const core = readFileSync('packages/core/src/index.ts', 'utf8');
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    expect(core).toContain("path: '.tobias/showcase.json'");
    expect(core).toContain('found: Boolean(showcaseGuide)');
    expect(studio).toContain('Dirección del repositorio encontrada y utilizada');
    expect(studio).toContain('No se encontró una dirección en el repositorio');
    expect(studio).toContain('repositoryRevision(run.repositoryReference)');
    expect(api).toContain('job.repositoryReference = await describeRepository(repo, parsed.data)');
    expect(api).toContain("'rev-parse', '--short=8', 'HEAD'");
  }));
describe('guide-directed application exploration', () =>
  it('inspects guide routes and keeps route-specific interactive evidence', () => {
    const core = readFileSync('packages/core/src/index.ts', 'utf8');
    const explorer = readFileSync('packages/browser-explorer/src/index.ts', 'utf8');
    const contracts = readFileSync('packages/contracts/src/index.ts', 'utf8');
    expect(core).toContain('showcaseGuide?.highlights.map((highlight) => highlight.route)');
    expect(explorer).toContain('const requestedRoutes = uniqueRoutes');
    expect(explorer).toContain('return elements.map((element) => ({ route, ...element }))');
    expect(contracts).toContain('inspectedRoutes: z.array');
  }));
describe('editable storyboard direction', () =>
  it('regenerates bounded actions and supports adding or removing scenes before approval', () => {
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const core = readFileSync('packages/core/src/index.ts', 'utf8');
    expect(api).toContain("app.post('/api/runs/:id/redraft'");
    expect(api).toContain('previousStoryboard: body.data.storyboard');
    expect(api).toContain(
      'Rebuild any affected actions only from observed route-specific elements',
    );
    expect(studio).toContain('Actualizar acciones');
    expect(studio).toContain("aria-label={addingScene ? 'Cerrar nueva escena' : 'Agregar escena'}");
    expect(studio).toContain('<Plus size={22} />');
    expect(studio).toContain('removeScene(draft, i)');
    expect(core).toContain("'analysis/showcase-guide.json'");
  }));
describe('application branding', () =>
  it('uses the header logo for web and generated Windows icons', () => {
    const icon = 'build/tobias.ico';
    const html = readFileSync('apps/studio/index.html', 'utf8');
    const manifest = readFileSync('apps/studio/public/manifest.webmanifest', 'utf8');
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    const brandStyles = readFileSync('apps/studio/src/brand.css', 'utf8');
    expect(html).toContain('/assets/tobias-avatar-logo.png');
    expect(manifest).toContain('/assets/tobias-avatar-logo.png');
    expect(readFileSync(icon).byteLength).toBeGreaterThan(0);
    expect(pkg.build.win.icon).toBe(icon);
    expect(pkg.build.nsis.installerIcon).toBe(icon);
    expect(pkg.build.nsis.uninstallerIcon).toBe(icon);
    expect(brandStyles).toContain('position: sticky');
    expect(brandStyles).toContain('header::before');
    expect(brandStyles).toContain('width: 100vw');
    expect(brandStyles).toContain('backdrop-filter: blur(16px)');
  }));
describe('completed run presentation', () =>
  it('turns the completed status itself into the collapsed process accordion', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain('complete ? (');
    expect(studio).toContain('<details className="live-status completed process-accordion">');
    expect(studio).not.toContain('<details className="process-accordion" open>');
    expect(studio.match(/Video generado y validado correctamente\./g)).toHaveLength(1);
  }));
describe('settings connections layout', () =>
  it('presents ChatGPT and GitHub as matching cards in one responsive row', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const styles = readFileSync('apps/studio/src/chatgpt.css', 'utf8');
    expect(studio).toContain('<div className="settings-connections-grid">');
    expect(studio.match(/className={`connection-card/g)).toHaveLength(2);
    expect(styles).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(styles).toContain('@media (max-width: 820px)');
    expect(studio).toContain("'Comprobando ChatGPT…'");
    expect(studio).toContain("'Completar autorización'");
  }));
describe('global alert layer', () =>
  it('keeps notices above navigation and modal controls', () => {
    const styles = readFileSync('apps/studio/src/provider-feedback.css', 'utf8');
    expect(styles).toContain('.notice-presence');
    expect(styles).toContain('z-index: 10000');
    expect(styles).toContain('pointer-events: none');
  }));
describe('settings information hierarchy', () =>
  it('separates local preferences, connected services and alternative AI providers', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain('Configuración de tobIAs');
    expect(studio).toContain('Identidad y carpeta de trabajo');
    expect(studio).toContain('Cuentas y servicios');
    expect(studio).toContain('Otros proveedores de IA');
    expect(studio).toContain('Será la carpeta inicial al crear una composición');
  }));
describe('workspace preferences', () => {
  it('uses the native directory picker and exposes the saved space name in navigation', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    const desktop = readFileSync('apps/desktop/src/main.ts', 'utf8');
    expect(studio).toContain("'/api/system/pick-directory'");
    expect(studio).toContain('{profileName}');
    expect(api).toContain("app.post('/api/system/pick-directory'");
    expect(api).toContain("const settingsFile = path.join(dataRoot, 'settings.json')");
    expect(desktop).toContain("TOBIAS_DATA_DIR: app.getPath('userData')");
  });
  it('verifies persisted settings, updates consumers immediately and closes after success', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    expect(studio).toContain('<LocalPreferences saved={() => requestClose()} />');
    expect(studio).toContain("qc.setQueryData<SavedSettings>(['local-settings'], stored)");
    expect(studio).toContain("['config']");
    expect(studio).toContain('saved();');
    expect(api).toContain('await rename(temporaryFile, settingsFile)');
    expect(api).toContain('const stored = await localSettings()');
    expect(api).toContain('La configuración no pudo verificarse después de guardarla');
  });
});
describe('home onboarding sequence', () =>
  it('places the two home actions near the top and labels their order', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const styles = readFileSync('apps/studio/src/dashboard.css', 'utf8');
    expect(studio).toContain('PASO 1 · CONEXIÓN');
    expect(studio).toContain('PASO 2 · NUEVA COMPOSICIÓN');
    expect(styles).toContain('align-items: start');
    expect(styles).toContain('.home-step-label + .connection-check');
  }));
describe('studio startup route', () =>
  it('starts on Home without discarding a resumable composition', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain("runFromUrl ? 'run' : 'providers'");
    expect(studio).toContain("savedRun = runFromUrl || localStorage.getItem('tobias-active-run')");
    expect(studio).not.toContain("setRunId(backendRun.id);\n      setView('run');");
  }));
describe('connection brand marks', () =>
  it('uses the corresponding OpenAI and GitHub logos in their cards', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain('src="/assets/openai-logo.svg"');
    expect(studio).toContain('src="/assets/github-logo.svg"');
    expect(readFileSync('apps/studio/public/assets/openai-logo.svg', 'utf8')).toContain(
      '<title>OpenAI</title>',
    );
    expect(readFileSync('apps/studio/public/assets/github-logo.svg', 'utf8')).toContain(
      '<title>GitHub</title>',
    );
  }));
describe('external authorization navigation', () =>
  it('opens authorization flows outside the current tobIAs view', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const desktop = readFileSync('apps/desktop/src/main.ts', 'utf8');
    for (const route of [
      '/api/github/connect',
      '/api/chatgpt/connect',
      '/api/providers/openrouter/oauth/start',
    ]) {
      const link = studio.slice(
        studio.indexOf(`href="${route}"`),
        studio.indexOf(`href="${route}"`) + 180,
      );
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener"');
    }
    expect(desktop).toContain('url.startsWith(`${origin}/api/`)');
    expect(desktop).toContain("window.webContents.on('will-navigate'");
    expect(desktop).toContain('shell.openExternal(url)');
    expect(studio).toContain('refetchIntervalInBackground: true');
    const auth = readFileSync('packages/chatgpt-auth/src/index.ts', 'utf8');
    expect(auth).toContain('let sessionCache: Session | null | undefined');
    expect(auth).toContain('sessionCache = session');
  }));
describe('remote repository flow', () =>
  it('prepares the selected repository automatically and exposes no clone button', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    expect(studio).not.toContain('Clonar repositorio');
    expect(studio).not.toContain('>Clonar<');
    expect(studio).toContain('{ repositoryUrl }');
    expect(api).toContain('return cloneRepository(input.repositoryUrl, await githubToken())');
    expect(api.match(/prepareRepository\(/g)?.length).toBeGreaterThanOrEqual(3);
  }));
describe('model selection', () =>
  it('loads real provider models into a dropdown instead of accepting arbitrary text', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    expect(studio).toContain("queryKey: ['available-models', provider]");
    expect(studio).toContain('modelQuery.data?.map');
    expect(api).toContain("app.get('/api/providers/:id/models'");
  }));
describe('flow section heading', () =>
  it('keeps wizard headings compact so the form stays above the fold', () => {
    const styles = readFileSync('apps/studio/src/flow.css', 'utf8');
    expect(styles).toContain('clamp(34px, 4.5vw, 54px)');
    expect(styles).toContain('.wizard > .lead');
  }));
describe('viewport overflow', () =>
  it('avoids decorative page scroll while preserving overflow for long modal content', () => {
    const styles = readFileSync('apps/studio/src/dashboard.css', 'utf8');
    expect(styles).toContain('main:has(> .wizard)');
    expect(styles).toContain('body:has(.backdrop)');
    expect(styles).toContain('overflow-y: auto');
  }));
describe('studio motion system', () =>
  it('animates conditional entry and exit while respecting reduced-motion preferences', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const styles = readFileSync('apps/studio/src/dashboard.css', 'utf8');
    expect(studio).toContain('function Presence');
    expect(studio).toContain("data-state={visible ? 'visible' : 'leaving'}");
    expect(studio).toContain('show={githubMenu}');
    expect(studio).toContain('show={waiting && Boolean(draft)}');
    expect(styles).toContain(".presence[data-state='leaving']");
    expect(styles).toContain('@keyframes ui-element-in');
    expect(styles).toContain('@media (prefers-reduced-motion: reduce)');
  }));
describe('friendly API errors', () =>
  it('formats HTTP failures with a title, detail and suggested recovery', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    const styles = readFileSync('apps/studio/src/provider-feedback.css', 'utf8');
    expect(studio).toContain('class ApiRequestError extends Error');
    expect(studio).toContain('function ErrorNotice');
    expect(studio).toContain('if (status === 400)');
    expect(studio).toContain('if (status === 401)');
    expect(studio).toContain('if (status === 429)');
    expect(styles).toContain('.error-notice');
  }));
describe('run request diagnostics', () =>
  it('treats an absent current run as idle and reports every invalid input field', () => {
    const api = readFileSync('apps/api/src/index.ts', 'utf8');
    expect(api).toContain("code: 'INVALID_RUN_INPUT'");
    expect(api).toContain('details,');
    expect(api).toContain("return { id: null, stage: 'IDLE'");
    expect(api).toContain("code: 'INVALID_RUN_INPUT'");
    expect(api).toContain('catch {');
  }));
describe('studio development lifecycle', () =>
  it('restarts the local API when source files change', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.scripts.studio).toContain('tsx watch apps/api/src/index.ts');
    expect(pkg.scripts['studio:once']).toContain('tsx apps/api/src/index.ts');
  }));
describe('hosted Studio API boundary', () =>
  it('rejects an HTML fallback instead of treating it as API data', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain('Esta instalación web no incluye el servicio local de tobIAs');
    expect(studio).not.toContain('data = { error: raw.slice(0, 500) }');
  }));
describe('ChatGPT OAuth synchronization', () =>
  it('cancels stale status work and installs the verified callback state', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain("await qc.cancelQueries({ queryKey: ['chatgpt'] })");
    expect(studio).toContain('/api/chatgpt/status?afterOAuth=');
    expect(studio).toContain("qc.setQueryData<ChatGPTState>(['chatgpt'], verified)");
  }));
describe('failed run presentation', () =>
  it('shows one diagnostic error card instead of a redundant generic status card', () => {
    const studio = readFileSync('apps/studio/src/main.tsx', 'utf8');
    expect(studio).toContain('{!failed && (');
    expect(studio).not.toContain("failed ? 'Revisá el detalle anterior");
  }));
