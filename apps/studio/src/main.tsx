import React, {
  Component,
  useEffect,
  useMemo,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clapperboard,
  Code2,
  Download,
  FolderOpen,
  GitBranch,
  KeyRound,
  LibraryBig,
  LoaderCircle,
  LogIn,
  Play,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import './styles.css';
import './flow.css';
import './chatgpt.css';
import './settings.css';
import './status.css';
import './recovery.css';
import './provider-feedback.css';
import './brand.css';
import './library.css';
import './repository-picker.css';
import './visual-fixes.css';
import './dashboard.css';
type Provider = {
  id: string;
  name: string;
  company: string;
  description: string;
  auth: 'oauth' | 'api-key';
  keyUrl: string;
  docsUrl: string;
  defaultModel: string;
  connected: boolean;
  source?: 'environment' | 'vault' | null;
};
type ChatGPTState = { connected: boolean; sharing: boolean; email?: string; name?: string };
type RemovedProvider = { ok: true; id: string; connected: false; source: null };
type Scene = {
  id: string;
  title: string;
  description: string;
  startUrl: string;
  rationale: string;
  visualImpact: number;
  expectedOutcome: string;
  durationMs: number;
  actions: Array<{ type: string; durationMs?: number; timeoutMs?: number }>;
};
type Storyboard = {
  creativeConcept: string;
  objective: string;
  targetAudience: string;
  targetDurationSeconds: number;
  scenes: Scene[];
  timing?: {
    requestedDurationSeconds: number;
    plannedDurationSeconds: number;
    minimumDurationSeconds: number;
    adjusted: boolean;
    warnings: string[];
  };
};
type Run = {
  id: string;
  stage: string;
  message: string;
  startedAt?: string;
  updatedAt?: string;
  error?: string;
  guideReference?: {
    path: '.tobias/showcase.json';
    found: boolean;
    highlightCount: number;
  };
  repositoryReference?: {
    label: string;
    source: 'local' | 'remote';
    branch?: string;
    commit?: string;
  };
  captureFailures?: Array<{ sceneId: string; title: string; error: string }>;
  storyboard?: Storyboard;
  manifest?: { assets: Array<{ title: string; description: string }> };
  events: Array<{ stage: string; message: string; timestamp: string }>;
};
type Composition = {
  id: string;
  stage: string;
  message: string;
  startedAt: string;
  updatedAt: string;
  parentId?: string;
  revisionPrompt?: string;
  input: { url: string; repo: string; provider: string; targetDurationSeconds?: number };
};
type GitHubRepository = {
  name: string;
  nameWithOwner: string;
  url: string;
  isPrivate: boolean;
  description?: string;
  technology: string;
};
type GitHubState = {
  configured: boolean;
  connected: boolean;
  login?: string;
  name?: string;
  avatarUrl?: string;
  repositorySelection?: 'all' | 'selected';
};
const client = new QueryClient(),
  active = new Set([
    'VALIDATING_INPUT',
    'ANALYZING_REPOSITORY',
    'EXPLORING_APPLICATION',
    'GENERATING_STORYBOARD',
    'CAPTURING',
    'RENDERING',
    'VALIDATING_OUTPUT',
  ]);

function Presence({
  show,
  children,
  className = '',
}: {
  show: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(show);
  const [visible, setVisible] = useState(show);
  useEffect(() => {
    let frame = 0;
    let timer = 0;
    if (show) {
      setMounted(true);
      frame = requestAnimationFrame(() => setVisible(true));
    } else {
      setVisible(false);
      timer = window.setTimeout(() => setMounted(false), 200);
    }
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [show]);
  if (!mounted) return null;
  return (
    <div className={`presence ${className}`} data-state={visible ? 'visible' : 'leaving'}>
      {children}
    </div>
  );
}

function App() {
  const qc = useQueryClient(),
    { data: providers = [] } = useQuery<Provider[]>({
      queryKey: ['providers'],
      queryFn: () => json('/api/providers'),
      refetchOnWindowFocus: 'always',
      refetchInterval: 2000,
    }),
    { data: config } = useQuery<{ workspace: string; profileName: string; dataRoot: string }>({
      queryKey: ['config'],
      queryFn: () => json('/api/config'),
    }),
    {
      data: chatgpt = { connected: false, sharing: false },
      isPending: chatgptPending,
      error: chatgptError,
    } = useQuery<ChatGPTState>({
      queryKey: ['chatgpt'],
      queryFn: () => json('/api/chatgpt/status'),
      refetchOnWindowFocus: 'always',
      refetchInterval: 2000,
      refetchIntervalInBackground: true,
    }),
    { data: github = { configured: false, connected: false } } = useQuery<GitHubState>({
      queryKey: ['github-status'],
      queryFn: () => json('/api/github/status'),
      refetchOnWindowFocus: 'always',
      refetchInterval: 2000,
    }),
    runFromUrl = new URLSearchParams(location.search).get('run') ?? '',
    savedRun = runFromUrl || localStorage.getItem('tobias-active-run') || '';
  const { data: backendRun } = useQuery<{ id: string | null; stage: string }>({
    queryKey: ['current-run'],
    queryFn: () => json('/api/runs/current'),
    enabled: !savedRun,
    retry: false,
  });
  const [view, setView] = useState<'providers' | 'create' | 'run' | 'library'>(
      runFromUrl ? 'run' : 'providers',
    ),
    [selected, setSelected] = useState<Provider | null>(null),
    [settings, setSettings] = useState(false),
    [notice, setNotice] = useState(''),
    [runId, setRunId] = useState(savedRun);
  useEffect(() => {
    if (savedRun) localStorage.setItem('tobias-active-run', savedRun);
    const params = new URLSearchParams(location.search);
    const source = params.get('connected');
    const githubError = params.get('githubError');
    if (githubError) setNotice(`GitHub no pudo conectarse: ${githubError}`);
    if (source) {
      if (source === 'chatgpt') {
        setNotice('Confirmando la conexión con ChatGPT…');
        void (async () => {
          await qc.cancelQueries({ queryKey: ['chatgpt'] });
          try {
            const verified = await json<ChatGPTState>(
              `/api/chatgpt/status?afterOAuth=${Date.now()}`,
            );
            qc.setQueryData<ChatGPTState>(['chatgpt'], verified);
            setNotice(
              verified.sharing
                ? 'ChatGPT quedó conectado y autorizado.'
                : 'ChatGPT se conectó, pero falta autorizar el uso del plan.',
            );
          } catch (error) {
            setNotice(
              error instanceof Error
                ? `No pudimos confirmar ChatGPT: ${error.message}`
                : 'No pudimos confirmar la conexión con ChatGPT.',
            );
          }
        })();
      } else {
        setNotice(
          source === 'github'
            ? 'GitHub quedó conectado. Ya podés elegir los repositorios autorizados.'
            : 'Proveedor conectado correctamente.',
        );
      }
      history.replaceState({}, '', location.pathname);
      qc.invalidateQueries({ queryKey: ['providers'] });
      if (source !== 'chatgpt') qc.invalidateQueries({ queryKey: ['chatgpt'] });
      qc.invalidateQueries({ queryKey: ['github-status'] });
      qc.invalidateQueries({ queryKey: ['github-repositories'] });
    }
    if (githubError && !source) history.replaceState({}, '', location.pathname);
  }, [qc]);
  useEffect(() => {
    const refreshChatGPT = () => void qc.invalidateQueries({ queryKey: ['chatgpt'] });
    window.addEventListener('focus', refreshChatGPT);
    document.addEventListener('visibilitychange', refreshChatGPT);
    return () => {
      window.removeEventListener('focus', refreshChatGPT);
      document.removeEventListener('visibilitychange', refreshChatGPT);
    };
  }, [qc]);
  useEffect(() => {
    if (
      !runId &&
      backendRun?.id &&
      !['COMPLETED', 'FAILED', 'CANCELLED'].includes(backendRun.stage)
    ) {
      localStorage.setItem('tobias-active-run', backendRun.id);
      setRunId(backendRun.id);
    }
  }, [backendRun, runId]);
  const connected = providers.filter((p) => p.connected),
    remove = useMutation({
      mutationFn: (id: string) =>
        json<RemovedProvider>(`/api/providers/${id}/credential`, { method: 'DELETE' }),
      onMutate: async (id) => {
        await qc.cancelQueries({ queryKey: ['providers'] });
        const previous = qc.getQueryData<Provider[]>(['providers']);
        qc.setQueryData<Provider[]>(['providers'], (current) =>
          current?.map((provider) =>
            provider.id === id ? { ...provider, connected: false, source: null } : provider,
          ),
        );
        return { previous };
      },
      onSuccess: async (removed) => {
        qc.setQueryData<Provider[]>(['providers'], (current) =>
          current?.map((provider) =>
            provider.id === removed.id
              ? { ...provider, connected: removed.connected, source: removed.source }
              : provider,
          ),
        );
        const verified = await json<Provider[]>('/api/providers');
        qc.setQueryData(['providers'], verified);
        if (verified.some((provider) => provider.id === removed.id && provider.connected)) {
          throw new Error('La conexión sigue activa después del borrado. Reiniciá Studio.');
        }
        setNotice('Conexión eliminada.');
      },
      onError: (error, _id, context) => {
        if (context?.previous) qc.setQueryData(['providers'], context.previous);
        setNotice(error.message);
      },
    }),
    disconnect = useMutation({
      mutationFn: () => json('/api/chatgpt/session', { method: 'DELETE' }),
      onMutate: () =>
        qc.setQueryData<ChatGPTState>(['chatgpt'], { connected: false, sharing: false }),
      onSettled: () => qc.invalidateQueries({ queryKey: ['chatgpt'] }),
    }),
    go = (v: 'providers' | 'create' | 'run' | 'library') => {
      const navigate = () => {
        setView(v);
        scrollTo({ top: 0, behavior: 'instant' });
      };
      const transitionDocument = document as Document & {
        startViewTransition?: (update: () => void) => unknown;
      };
      if (transitionDocument.startViewTransition) transitionDocument.startViewTransition(navigate);
      else navigate();
    };
  const openSettings = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['providers'] }),
      qc.invalidateQueries({ queryKey: ['chatgpt'] }),
    ]);
    setSettings(true);
  };
  return (
    <main>
      <Header
        view={view}
        home={() => go('providers')}
        create={() => go('create')}
        openSettings={openSettings}
        openLibrary={() => go('library')}
        profileName={config?.profileName ?? 'Mi espacio'}
      />
      <Presence show={Boolean(notice)} className="notice-presence">
        <div className="notice">
          <Check size={18} />
          {notice}
          <button onClick={() => setNotice('')}>
            <X size={16} />
          </button>
        </div>
      </Presence>
      {view === 'providers' && (
        <Landing
          connected={chatgpt.sharing || connected.length > 0}
          label={
            chatgptPending
              ? 'Comprobando la conexión con ChatGPT…'
              : chatgpt.sharing
                ? `ChatGPT · ${chatgpt.email ?? 'plan autorizado'}`
                : connected.length
                  ? `${connected.length} proveedor${connected.length === 1 ? '' : 'es'} conectado${connected.length === 1 ? '' : 's'}`
                  : 'Modo de prueba disponible'
          }
          configure={openSettings}
          start={() => go('create')}
        />
      )}
      {view === 'create' && (
        <CreateForm
          providers={connected}
          chatgpt={chatgpt}
          workspace={config?.workspace ?? '.'}
          created={(id) => {
            localStorage.setItem('tobias-active-run', id);
            setRunId(id);
            go('run');
          }}
        />
      )}
      {view === 'library' && (
        <Compositions
          open={(id) => {
            localStorage.setItem('tobias-active-run', id);
            setRunId(id);
            go('run');
          }}
        />
      )}
      {view === 'run' && runId && (
        <RunView
          id={runId}
          again={() => {
            localStorage.removeItem('tobias-active-run');
            setRunId('');
            go('create');
          }}
        />
      )}
      {settings && (
        <SettingsModal
          providers={providers}
          chatgpt={chatgpt}
          chatgptPending={chatgptPending}
          chatgptError={chatgptError}
          refreshChatGPT={() => qc.invalidateQueries({ queryKey: ['chatgpt'] })}
          github={github}
          close={() => setSettings(false)}
          disconnect={() => disconnect.mutate()}
          select={(p) => setSelected(p)}
          remove={(id) => remove.mutateAsync(id)}
        />
      )}
      {selected && (
        <CredentialDialog
          provider={selected}
          close={() => setSelected(null)}
          saved={() => {
            setSelected(null);
            qc.invalidateQueries({ queryKey: ['providers'] });
            setNotice(`${selected.name} quedó conectado correctamente.`);
          }}
        />
      )}
    </main>
  );
}
function Landing({
  connected,
  label,
  configure,
  start,
}: {
  connected: boolean;
  label: string;
  configure: () => void;
  start: () => void;
}) {
  return (
    <section className="landing">
      <div className="landing-copy">
        <p className="eyebrow">DASHBOARD LOCAL</p>
        <h1>
          Tu espacio
          <br />
          de trabajo.
        </h1>
        <p className="lead">
          Analizá una aplicación real, aprobá su storyboard y generá un showcase listo para
          compartir.
        </p>
        <p className="home-step-label">PASO 1 · CONEXIÓN</p>
        <div className={`connection-check ${connected ? 'ready' : ''}`}>
          <span>{connected ? <Check /> : <Settings />}</span>
          <div>
            <b>{connected ? 'Conexión lista' : 'Configuración pendiente'}</b>
            <small>{label}</small>
          </div>
          <button className="secondary" onClick={configure}>
            {connected ? 'Administrar' : 'Configurar'}
          </button>
        </div>
      </div>
      <div className="landing-cta-column">
        <button className="landing-cta" onClick={start}>
          <span className="landing-step-label">PASO 2 · NUEVA COMPOSICIÓN</span>
          <Clapperboard size={36} />
          <span>
            <strong>¡Empecemos!</strong>
            <small>Crear una nueva composición</small>
          </span>
        </button>
      </div>
    </section>
  );
}
function SettingsModal({
  providers,
  chatgpt,
  chatgptPending,
  chatgptError,
  refreshChatGPT,
  github,
  close,
  disconnect,
  select,
  remove,
}: {
  providers: Provider[];
  chatgpt: ChatGPTState;
  chatgptPending: boolean;
  chatgptError: Error | null;
  refreshChatGPT: () => void;
  github: GitHubState;
  close: () => void;
  disconnect: () => void;
  select: (p: Provider) => void;
  remove: (id: string) => Promise<unknown>;
}) {
  const [closing, setClosing] = useState(false);
  const requestClose = (after?: () => void) => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      close();
      after?.();
    }, 180);
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close, closing]);
  return (
    <div
      className={`backdrop settings-backdrop ${closing ? 'modal-closing' : ''}`}
      onMouseDown={(event) => event.target === event.currentTarget && requestClose()}
    >
      <div className="settings-modal">
        <div className="settings-head">
          <div>
            <p className="eyebrow">CONFIGURACIÓN</p>
            <h2>Configuración de tobIAs</h2>
            <p>Administrá el espacio local y las cuentas que tobIAs puede utilizar.</p>
          </div>
          <button
            className="close"
            onClick={() => requestClose()}
            aria-label="Cerrar configuración"
          >
            <X />
          </button>
        </div>
        <LocalPreferences saved={() => requestClose()} />
        <section className="settings-section">
          <div className="settings-section-head">
            <p className="eyebrow">CONEXIONES</p>
            <h3>Cuentas y servicios</h3>
            <p>
              ChatGPT genera la dirección creativa. GitHub permite analizar el código y la
              documentación de tus repositorios autorizados.
            </p>
          </div>
          <div className="settings-connections-grid">
            <ChatGPTCard
              state={chatgpt}
              pending={chatgptPending}
              error={chatgptError}
              refresh={refreshChatGPT}
              disconnect={disconnect}
            />
            <GitHubCard state={github} />
          </div>
        </section>
        <details>
          <summary>
            Otros proveedores de IA{' '}
            <span>{providers.filter((p) => p.connected).length} conectadas</span>
          </summary>
          <div className="grid settings-grid">
            {providers.map((p, i) => (
              <ProviderCard
                key={p.id}
                p={p}
                i={i}
                select={(provider) => {
                  requestClose(() => select(provider));
                }}
                remove={remove}
              />
            ))}
          </div>
        </details>
        <div className="settings-foot">
          <ShieldCheck size={16} /> Las credenciales se guardan en el almacén seguro del sistema
          operativo.
        </div>
      </div>
    </div>
  );
}
function LocalPreferences({ saved }: { saved: () => void }) {
  const qc = useQueryClient();
  type SavedSettings = { profileName: string; defaultWorkspace: string };
  const { data } = useQuery<SavedSettings>({
    queryKey: ['local-settings'],
    queryFn: () => json('/api/settings'),
  });
  const [profileName, setProfileName] = useState('Mi espacio');
  const [defaultWorkspace, setDefaultWorkspace] = useState('');
  useEffect(() => {
    if (data) {
      setProfileName(data.profileName);
      setDefaultWorkspace(data.defaultWorkspace);
    }
  }, [data]);
  const save = useMutation({
    mutationFn: () =>
      json<SavedSettings>('/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ profileName, defaultWorkspace }),
      }),
    onSuccess: async (stored) => {
      qc.setQueryData<SavedSettings>(['local-settings'], stored);
      qc.setQueryData<{ workspace: string; profileName: string; dataRoot: string }>(
        ['config'],
        (current) => ({
          workspace: stored.defaultWorkspace,
          profileName: stored.profileName,
          dataRoot: current?.dataRoot ?? '',
        }),
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['local-settings'] }),
        qc.invalidateQueries({ queryKey: ['config'] }),
      ]);
      saved();
    },
  });
  const pickWorkspace = useMutation({
    mutationFn: () =>
      json<{ path: string }>('/api/system/pick-directory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initialPath: defaultWorkspace || undefined }),
      }),
    onSuccess: (selected) => setDefaultWorkspace(selected.path),
  });
  return (
    <section className="local-preferences">
      <div>
        <p className="eyebrow">ESPACIO LOCAL</p>
        <h2>Identidad y carpeta de trabajo</h2>
        <p>Definí cómo se llama este espacio y dónde buscar proyectos por defecto.</p>
      </div>
      <label>
        <span>Nombre del espacio</span>
        <input value={profileName} onChange={(event) => setProfileName(event.target.value)} />
        <small>Se muestra para identificar esta instalación local de tobIAs.</small>
      </label>
      <label>
        <span>Carpeta de proyectos predeterminada</span>
        <div className="settings-directory-picker">
          <input
            value={defaultWorkspace}
            readOnly
            aria-label="Carpeta de proyectos predeterminada"
          />
          <button
            type="button"
            className="secondary"
            disabled={pickWorkspace.isPending}
            onClick={() => pickWorkspace.mutate()}
          >
            {pickWorkspace.isPending ? <LoaderCircle className="spin" /> : <FolderOpen />}
            Buscar carpeta
          </button>
        </div>
        <small>Será la carpeta inicial al crear una composición desde un repositorio local.</small>
      </label>
      <button
        className="primary"
        disabled={!profileName.trim() || !defaultWorkspace.trim() || save.isPending}
        onClick={() => save.mutate()}
      >
        {save.isPending ? <LoaderCircle className="spin" /> : <Check />}
        Guardar espacio local
      </button>
      <ErrorNotice error={save.error} context="guardar la configuración" />
      <ErrorNotice error={pickWorkspace.error} context="elegir la carpeta de proyectos" />
    </section>
  );
}
function GitHubCard({ state }: { state: GitHubState }) {
  const qc = useQueryClient();
  const disconnectGitHub = useMutation({
    mutationFn: () => json('/api/github/session', { method: 'DELETE' }),
    onSuccess: () => {
      qc.setQueryData<GitHubState>(['github-status'], { configured: true, connected: false });
      qc.removeQueries({ queryKey: ['github-repositories'] });
    },
  });
  return (
    <section className={`connection-card ${state.connected ? 'connected' : ''}`}>
      <div className="connection-card-head">
        <span className="connection-card-icon">
          <img src="/assets/github-logo.svg" alt="" aria-hidden="true" />
        </span>
        <div>
          <p className="eyebrow">GITHUB</p>
          <h2>{state.connected ? `GitHub · ${state.login}` : 'Conectar GitHub'}</h2>
        </div>
      </div>
      <p className="connection-card-description">
        {state.connected
          ? 'tobIAs puede analizar el código y la documentación de los repositorios que autorizaste.'
          : 'Autorizá tu cuenta para elegir repositorios públicos, privados y de organizaciones.'}
      </p>
      {state.connected && (
        <small className="connection-card-status">
          <Check size={13} /> App autorizada
        </small>
      )}
      {!state.configured && (
        <p className="error">
          La distribución todavía no tiene configurada la GitHub App de tobIAs.
        </p>
      )}
      <ErrorNotice error={disconnectGitHub.error} context="desconectar GitHub" />
      <div className="connection-card-action">
        {state.configured && !state.connected && (
          <a
            className="connection-primary"
            href="/api/github/connect"
            target="_blank"
            rel="noopener"
          >
            <Code2 size={18} /> Conectar con GitHub
          </a>
        )}
        {state.connected && (
          <button
            className="secondary"
            disabled={disconnectGitHub.isPending}
            onClick={() => disconnectGitHub.mutate()}
          >
            {disconnectGitHub.isPending && <LoaderCircle className="spin" size={16} />}
            Desconectar GitHub
          </button>
        )}
      </div>
    </section>
  );
}
function ChatGPTCard({
  state,
  pending,
  error,
  refresh,
  disconnect,
}: {
  state: ChatGPTState;
  pending: boolean;
  error: Error | null;
  refresh: () => void;
  disconnect: () => void;
}) {
  return (
    <section className={`connection-card ${state.connected ? 'connected' : ''}`}>
      <div className="connection-card-head">
        <span className="connection-card-icon">
          <img src="/assets/openai-logo.svg" alt="" aria-hidden="true" />
        </span>
        <div>
          <p className="eyebrow">CHATGPT</p>
          <h2>
            {pending
              ? 'Comprobando ChatGPT…'
              : error
                ? 'No pudimos comprobar ChatGPT'
                : state.connected
                  ? `ChatGPT · ${state.name ?? state.email ?? 'cuenta conectada'}`
                  : 'Conectar ChatGPT'}
          </h2>
        </div>
      </div>
      <p className="connection-card-description">
        {pending
          ? 'Estamos verificando la sesión guardada de forma segura.'
          : error
            ? error.message
            : state.sharing
              ? 'tobIAs usará tu plan autorizado para generar la dirección creativa del showcase.'
              : state.connected
                ? 'La cuenta está conectada, pero falta autorizar el uso directo de tu plan.'
                : 'Conectá una cuenta Plus o Pro elegible sin configurar una API key.'}
      </p>
      {state.connected && (
        <small className="connection-card-status">
          <Check size={13} /> {state.email} · Uso del plan{' '}
          {state.sharing ? 'habilitado' : 'no habilitado'}
        </small>
      )}
      <div className="connection-card-action">
        {pending ? (
          <button className="secondary" disabled>
            <LoaderCircle className="spin" size={16} /> Comprobando…
          </button>
        ) : error ? (
          <button className="secondary" onClick={refresh}>
            Reintentar comprobación
          </button>
        ) : state.sharing ? (
          <button className="secondary" onClick={disconnect}>
            Desconectar ChatGPT
          </button>
        ) : (
          <>
            <a
              className="connection-primary"
              href="/api/chatgpt/connect"
              target="_blank"
              rel="noopener"
              data-oai-siwc-button
            >
              <LogIn size={18} />{' '}
              {state.connected ? 'Completar autorización' : 'Continuar con ChatGPT'}
            </a>
            {state.connected && (
              <button className="secondary" onClick={disconnect}>
                Desconectar
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
function Header({
  view,
  home,
  create,
  openSettings,
  openLibrary,
  profileName,
}: {
  view: string;
  home: () => void;
  create: () => void;
  openSettings: () => void;
  openLibrary: () => void;
  profileName: string;
}) {
  return (
    <header>
      <button className="brand" onClick={home} aria-label="Ir al inicio">
        <img
          className="brand-logo"
          src="/assets/tobias-avatar-logo.png"
          alt=""
          aria-hidden="true"
        />
        <span>
          tob<span>IA</span>s
        </span>
      </button>
      <div className="header-actions">
        <button className={`back ${view === 'library' ? 'active' : ''}`} onClick={openLibrary}>
          <LibraryBig size={17} /> Composiciones
        </button>
        <button className={`back ${view === 'create' ? 'active' : ''}`} onClick={create}>
          <Clapperboard size={17} /> Nueva
        </button>
        <button className="settings-trigger" onClick={openSettings}>
          <Settings size={17} /> {profileName}
        </button>
      </div>
    </header>
  );
}
function ProviderCard({
  p,
  i,
  select,
  remove,
}: {
  p: Provider;
  i: number;
  select: (p: Provider) => void;
  remove: (id: string) => Promise<unknown>;
}) {
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const removeConnection = async () => {
    setRemoving(true);
    setRemoveError('');
    try {
      await remove(p.id);
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : String(error));
    } finally {
      setRemoving(false);
    }
  };
  return (
    <article
      className={`card ${p.connected ? 'connected' : ''}`}
      style={{ '--delay': `${i * 60}ms` } as React.CSSProperties}
    >
      <div className={`provider-icon ${p.id}`}>{p.name.slice(0, 2)}</div>
      <div className="status">
        {p.connected ? (
          <>
            <Check size={13} /> Conectado{p.source === 'environment' ? ' · entorno' : ''}
          </>
        ) : (
          'No conectado'
        )}
      </div>
      <h3>{p.name}</h3>
      <p>{p.description}</p>
      <div className="model">
        Modelo inicial <strong>{p.defaultModel}</strong>
      </div>
      {p.connected ? (
        <div className="actions">
          <button className="primary" onClick={() => select(p)}>
            <KeyRound size={16} /> Administrar
          </button>
          <button
            className="icon-button danger"
            aria-label={
              p.source === 'environment'
                ? 'Conexión administrada por variable de entorno'
                : 'Desconectar'
            }
            title={
              p.source === 'environment'
                ? 'Quitá la variable de entorno indicada para desconectar'
                : 'Desconectar'
            }
            disabled={removing}
            onClick={removeConnection}
          >
            {removing ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}
          </button>
        </div>
      ) : p.auth === 'oauth' ? (
        <a
          className="primary full"
          href="/api/providers/openrouter/oauth/start"
          target="_blank"
          rel="noopener"
        >
          <LogIn size={16} /> Iniciar sesión
        </a>
      ) : (
        <button className="primary full" onClick={() => select(p)}>
          <KeyRound size={16} /> Conectar clave propia
        </button>
      )}
      {removeError && <p className="provider-error">{removeError}</p>}
      <a className="docs" href={p.docsUrl} target="_blank" rel="noreferrer">
        Documentación oficial <ArrowUpRight size={13} />
      </a>
    </article>
  );
}
function Compositions({ open }: { open: (id: string) => void }) {
  const qc = useQueryClient();
  const {
    data: items = [],
    isLoading,
    error,
  } = useQuery<Composition[]>({
    queryKey: ['compositions'],
    queryFn: () => json('/api/compositions'),
    refetchInterval: 2000,
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const removeComposition = useMutation({
    mutationFn: (id: string) => json(`/api/compositions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDelete(null);
      qc.invalidateQueries({ queryKey: ['compositions'] });
    },
  });
  const revise = useMutation({
    mutationFn: (id: string) =>
      json<{ id: string }>(`/api/compositions/${id}/revise`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt }),
      }),
    onSuccess: (created) => open(created.id),
  });

  return (
    <section className="wizard compositions">
      <p className="eyebrow">BIBLIOTECA LOCAL</p>
      <h1>Composiciones creadas</h1>
      <p className="lead">
        Abrí resultados anteriores, eliminá versiones o generá una nueva dirección desde un prompt.
      </p>
      {isLoading && <p className="library-empty">Cargando composiciones…</p>}
      {error && <p className="error">{error.message}</p>}
      {!isLoading && !items.length && (
        <p className="library-empty">Todavía no hay composiciones guardadas.</p>
      )}
      <div className="composition-list">
        {items.map((item) => (
          <article className="composition-card" key={item.id}>
            <div className="composition-main">
              <span className={`composition-stage ${item.stage.toLowerCase()}`}>
                {stageName(item.stage)}
              </span>
              <h2>{item.revisionPrompt || item.message}</h2>
              <p>{item.input.url}</p>
              <small>
                {new Date(item.updatedAt).toLocaleString()} · {item.input.provider} ·{' '}
                {item.input.targetDurationSeconds
                  ? `${item.input.targetDurationSeconds}s`
                  : 'Duración calculada por el storyboard'}
              </small>
            </div>
            <div className="composition-actions">
              <button className="primary" onClick={() => open(item.id)}>
                Abrir
              </button>
              <button
                className="secondary"
                onClick={() => {
                  setEditing(editing === item.id ? null : item.id);
                  setPrompt('');
                }}
              >
                <Sparkles size={16} /> Crear versión
              </button>
              <button
                className="icon-button danger"
                disabled={removeComposition.isPending}
                onClick={() =>
                  confirmDelete === item.id
                    ? removeComposition.mutate(item.id)
                    : setConfirmDelete(item.id)
                }
              >
                {confirmDelete === item.id ? <Check size={16} /> : <Trash2 size={16} />}
              </button>
            </div>
            <Presence show={editing === item.id} className="revision-presence">
              <div className="revision-box">
                <label>
                  ¿Qué querés cambiar?
                  <textarea
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder="Ej.: hacelo más dinámico, priorizá el dashboard y evitá repetir la portada"
                  />
                </label>
                <button
                  className="primary"
                  disabled={prompt.trim().length < 3 || revise.isPending}
                  onClick={() => revise.mutate(item.id)}
                >
                  {revise.isPending ? <LoaderCircle className="spin" /> : <Sparkles />}
                  Generar nueva versión
                </button>
                <ErrorNotice error={revise.error} context="crear una nueva versión" />
              </div>
            </Presence>
          </article>
        ))}
      </div>
    </section>
  );
}
function CreateForm({
  providers,
  chatgpt,
  workspace,
  created,
}: {
  providers: Provider[];
  chatgpt: ChatGPTState;
  workspace: string;
  created: (id: string) => void;
}) {
  const choices = useMemo(
    () => [
      ...(chatgpt.sharing
        ? [
            {
              id: 'chatgpt',
              name: 'ChatGPT (tu plan)',
              defaultModel: 'gpt-5.2',
              connected: true,
            } as Provider,
          ]
        : []),
      { id: 'mock', name: 'Director de prueba', defaultModel: 'mock', connected: true } as Provider,
      ...providers,
    ],
    [providers, chatgpt.sharing],
  );
  const [url, setUrl] = useState('http://127.0.0.1:4173'),
    [repo, setRepo] = useState(workspace),
    [localRepo, setLocalRepo] = useState(workspace),
    [repoMode, setRepoMode] = useState<'local' | 'git' | 'github'>('local'),
    [gitUrl, setGitUrl] = useState(''),
    [githubUrl, setGithubUrl] = useState(''),
    [githubMenu, setGithubMenu] = useState(false),
    [provider, setProvider] = useState(chatgpt.sharing ? 'chatgpt' : 'mock'),
    chosen = choices.find((x) => x.id === provider) ?? choices[0]!,
    [model, setModel] = useState(chosen.defaultModel);
  const modelQuery = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ['available-models', provider],
    queryFn: () =>
      json(provider === 'chatgpt' ? '/api/chatgpt/models' : `/api/providers/${provider}/models`),
    enabled: provider !== 'mock',
    retry: false,
  });
  const pickLocal = useMutation({
    mutationFn: () => json<{ path: string }>('/api/repositories/pick-local', { method: 'POST' }),
    onSuccess: (selected) => {
      setLocalRepo(selected.path);
      setRepo(selected.path);
    },
  });
  const github = useQuery<GitHubRepository[]>({
    queryKey: ['github-repositories'],
    queryFn: () => json('/api/repositories/github'),
    enabled: repoMode === 'github',
    retry: false,
  });
  const selectedGithub = github.data?.find((repository) => repository.url === githubUrl);
  const repositoryUrl = repoMode === 'git' ? gitUrl : repoMode === 'github' ? githubUrl : '';
  const repositoryReady =
    repoMode === 'local' ? Boolean(repo) : repositoryUrl.startsWith('https://');
  useEffect(() => setLocalRepo(workspace), [workspace]);
  useEffect(() => {
    setRepo(repoMode === 'local' ? localRepo : '');
  }, [repoMode, localRepo]);
  useEffect(() => {
    if (chatgpt.sharing && provider === 'mock') setProvider('chatgpt');
  }, [chatgpt.sharing, provider]);
  useEffect(() => setModel(chosen.defaultModel), [provider, chosen.defaultModel]);
  useEffect(() => {
    if (!modelQuery.data?.length) return;
    setModel(
      modelQuery.data.some((available) => available.id === chosen.defaultModel)
        ? chosen.defaultModel
        : modelQuery.data[0]!.id,
    );
  }, [chosen.defaultModel, modelQuery.data]);
  const create = useMutation({
    mutationFn: () =>
      json<{ id: string }>('/api/runs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          url,
          ...(repoMode === 'local' ? { repo } : { repositoryUrl }),
          provider,
          model,
        }),
      }),
    onSuccess: (d) => created(d.id),
  });
  return (
    <section className="wizard">
      <p className="eyebrow">PASO 2 · PROYECTO</p>
      <h1>¿Qué querés mostrar?</h1>
      <p className="lead">
        La aplicación debe estar ejecutándose. tobIAs analizará el repositorio autorizado y
        observará únicamente la interfaz visible.
      </p>
      <div className="form-card">
        <label>
          URL de la aplicación
          <input value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <fieldset className="repo-picker">
          <legend>Repositorio autorizado</legend>
          <div className="repo-tabs" role="tablist" aria-label="Origen del repositorio">
            <button
              type="button"
              className={repoMode === 'local' ? 'active' : ''}
              onClick={() => setRepoMode('local')}
            >
              <FolderOpen size={16} /> Local
            </button>
            <button
              type="button"
              className={repoMode === 'git' ? 'active' : ''}
              onClick={() => setRepoMode('git')}
            >
              <GitBranch size={16} /> URL Git
            </button>
            <button
              type="button"
              className={repoMode === 'github' ? 'active' : ''}
              onClick={() => setRepoMode('github')}
            >
              <Code2 size={16} /> Mis repos
            </button>
          </div>
          {repoMode === 'local' && (
            <div className="repo-source-row">
              <input value={repo} readOnly aria-label="Carpeta local seleccionada" />
              <button
                type="button"
                className="secondary"
                disabled={pickLocal.isPending}
                onClick={() => pickLocal.mutate()}
              >
                {pickLocal.isPending ? <LoaderCircle className="spin" /> : <FolderOpen />}
                Buscar carpeta
              </button>
            </div>
          )}
          {repoMode === 'git' && (
            <div className="repo-source-row repo-source-single">
              <input
                value={gitUrl}
                onChange={(event) => setGitUrl(event.target.value)}
                placeholder="https://github.com/usuario/repositorio.git"
                aria-label="URL HTTPS del repositorio Git"
              />
            </div>
          )}
          {repoMode === 'github' && (
            <div className="github-repos">
              {github.isLoading && <p>Cargando tus repositorios…</p>}
              <ErrorNotice error={github.error} context="cargar tus repositorios" />
              {github.data && (
                <div className="github-repo-select">
                  <div className="github-repo-field">
                    <span>Repositorio de GitHub</span>
                    <button
                      type="button"
                      className="github-repo-trigger"
                      aria-haspopup="listbox"
                      aria-expanded={githubMenu}
                      onClick={() => setGithubMenu((open) => !open)}
                    >
                      <b>{selectedGithub?.name ?? 'Elegí un repositorio…'}</b>
                      <span>{selectedGithub?.technology ?? ''}</span>
                      <ChevronDown size={16} />
                    </button>
                    <Presence show={githubMenu} className="github-menu-presence">
                      <div className="github-repo-menu" role="listbox">
                        {github.data.map((repository) => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={repository.url === githubUrl}
                            key={repository.nameWithOwner}
                            onClick={() => {
                              setGithubUrl(repository.url);
                              setGithubMenu(false);
                            }}
                          >
                            <b>{repository.name}</b>
                            <span>{repository.technology}</span>
                          </button>
                        ))}
                      </div>
                    </Presence>
                  </div>
                </div>
              )}
              {selectedGithub && (
                <div className="github-repo-detail">
                  <span>
                    <b>{selectedGithub.nameWithOwner}</b>
                    <small>{selectedGithub.description || 'Sin descripción'}</small>
                  </span>
                  <em>{selectedGithub.isPrivate ? 'Privado' : 'Público'}</em>
                </div>
              )}
              {github.data?.length === 0 && (
                <p>No hay repositorios autorizados para esta instalación.</p>
              )}
            </div>
          )}
          <ErrorNotice error={pickLocal.error} context="elegir la carpeta local" />
          {repoMode !== 'local' && repositoryReady && (
            <p className="repo-selected">
              <Check size={15} /> Listo para analizar código y documentación:{' '}
              {repoMode === 'github'
                ? (selectedGithub?.name ?? 'Repositorio seleccionado')
                : gitUrl}
            </p>
          )}
        </fieldset>
        <div className="form-row">
          <label>
            Director
            <select value={provider} onChange={(e) => setProvider(e.target.value)}>
              {choices.map((x) => (
                <option value={x.id} key={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Modelo
            <select
              value={model}
              disabled={provider === 'mock' || modelQuery.isLoading || Boolean(modelQuery.error)}
              onChange={(e) => setModel(e.target.value)}
            >
              {provider === 'mock' && <option value="mock">mock</option>}
              {provider !== 'mock' && modelQuery.isLoading && (
                <option value={model}>Cargando modelos…</option>
              )}
              {provider !== 'mock' && modelQuery.error && (
                <option value={model}>No se pudieron cargar</option>
              )}
              {modelQuery.data?.map((available) => (
                <option value={available.id} key={available.id}>
                  {available.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary launch"
            disabled={
              create.isPending ||
              !url ||
              !repositoryReady ||
              !model ||
              (provider !== 'mock' && !modelQuery.data?.length)
            }
            onClick={() => create.mutate()}
          >
            {create.isPending ? <LoaderCircle className="spin" /> : <Clapperboard />} Crear
            storyboard
          </button>
        </div>
        <ErrorNotice error={modelQuery.error} context="cargar los modelos disponibles" />
        <ErrorNotice error={create.error} context="iniciar la composición" />
      </div>
    </section>
  );
}
function RunView({ id, again }: { id: string; again: () => void }) {
  const [clock, setClock] = useState(Date.now());
  const [draft, setDraft] = useState<Storyboard | null>(null);
  const [newScenePrompt, setNewScenePrompt] = useState('');
  const [addingScene, setAddingScene] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { data: run, error } = useQuery<Run>({
      queryKey: ['run', id],
      queryFn: () => json(`/api/runs/${id}`),
      refetchInterval: (q) => {
        const s = q.state.data?.stage;
        return s && ['COMPLETED', 'FAILED', 'CANCELLED'].includes(s) ? false : 800;
      },
    }),
    action = useMutation({
      mutationFn: (a: 'approve' | 'cancel') =>
        json(`/api/runs/${id}/${a}`, {
          method: 'POST',
          ...(a === 'approve'
            ? {
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ storyboard: draft }),
              }
            : {}),
        }),
      onSuccess: () => client.invalidateQueries({ queryKey: ['run', id] }),
    }),
    redraft = useMutation({
      mutationFn: (instruction: string) =>
        json<{ storyboard: Storyboard }>(`/api/runs/${id}/redraft`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ storyboard: draft, instruction }),
        }),
      onSuccess: ({ storyboard }) => {
        setDraft(storyboard);
        setNewScenePrompt('');
        setAddingScene(false);
        void client.invalidateQueries({ queryKey: ['run', id] });
      },
    });
  useEffect(() => {
    if (run?.stage === 'AWAITING_APPROVAL' && run.storyboard)
      setDraft((current) => current ?? run.storyboard ?? null);
  }, [run?.stage, run?.storyboard]);
  if (error)
    return (
      <section className="wizard recovery">
        <p className="eyebrow">EJECUCIÓN INTERRUMPIDA</p>
        <h1>No pudimos recuperar el proceso.</h1>
        <ErrorNotice error={error} context="recuperar el proceso" />
        <p className="lead">
          Esto puede ocurrir si Studio se reinició. Los artefactos existentes permanecen en output.
        </p>
        <button className="primary" onClick={again}>
          Volver a empezar
        </button>
      </section>
    );
  if (!run)
    return (
      <section className="loading">
        <LoaderCircle className="spin" /> Preparando…
      </section>
    );
  const waiting = run.stage === 'AWAITING_APPROVAL',
    complete = run.stage === 'COMPLETED',
    failed = ['FAILED', 'CANCELLED'].includes(run.stage),
    started = run.startedAt ?? run.events[0]?.timestamp,
    elapsed = started ? Math.max(0, Math.floor((clock - new Date(started).getTime()) / 1000)) : 0,
    lastUpdate = run.updatedAt ?? run.events.at(-1)?.timestamp,
    quietSeconds = lastUpdate
      ? Math.max(0, Math.floor((clock - new Date(lastUpdate).getTime()) / 1000))
      : 0,
    slow = !waiting && !complete && !failed && quietSeconds >= 20;
  return (
    <section className="wizard run">
      <p className="eyebrow">PASO 3 · PRODUCCIÓN</p>
      <h1>
        {complete
          ? 'Tu showcase está listo.'
          : waiting
            ? 'Revisá la dirección.'
            : failed
              ? 'La ejecución se detuvo.'
              : 'Creando tu showcase…'}
      </h1>
      {failed ? (
        <ErrorNotice error={run.error ?? run.message} context="generar el showcase" />
      ) : (
        <p className="lead">{run.message}</p>
      )}
      {failed && Boolean(run.captureFailures?.length) && (
        <div className="capture-failures">
          <b>Escenas que necesitan revisión</b>
          {run.captureFailures?.map((failure) => (
            <div key={failure.sceneId}>
              <span>{failure.title}</span>
              <small>{failure.error}</small>
            </div>
          ))}
        </div>
      )}
      {complete ? (
        <details className="live-status completed process-accordion">
          <summary>
            <span className="process-status-icon">
              <Check />
            </span>
            <div>
              <b>{stageName(run.stage)}</b>
              <small>Video generado y validado correctamente.</small>
            </div>
            <span className="process-accordion-meta">
              {run.events.length} pasos <ChevronDown size={17} />
            </span>
          </summary>
          <Progress events={run.events} current={run.stage} />
        </details>
      ) : (
        <>
          {!failed && (
            <div className={`live-status ${waiting ? 'waiting' : slow ? 'slow' : ''}`}>
              <span>{waiting ? <ShieldCheck /> : <LoaderCircle className="spin" />}</span>
              <div>
                <b>{stageName(run.stage)}</b>
                <small>
                  {waiting
                    ? 'El storyboard está listo y espera tu aprobación.'
                    : slow
                      ? `Sigue trabajando en ${stageName(run.stage).toLowerCase()} · ${elapsed}s. Algunas etapas pueden tardar varios minutos.`
                      : `Proceso activo · ${elapsed}s transcurridos · última señal hace ${quietSeconds}s.`}
                </small>
              </div>
            </div>
          )}
          <Progress events={run.events} current={run.stage} />
        </>
      )}
      <Presence show={waiting && Boolean(draft)} className="storyboard-presence">
        {draft && (
          <div className="storyboard">
            <div className="story-head">
              <div>
                <p className="eyebrow">STORYBOARD EJECUTABLE · EDITABLE</p>
                <p className="storyboard-help">
                  Esto es lo que tobIAs ejecutará, no un prompt. Podés ajustar la dirección y los
                  tiempos; las acciones del navegador permanecen protegidas.
                </p>
              </div>
              <span>
                {draft.targetDurationSeconds}s · {draft.scenes.length} escenas
              </span>
            </div>
            {run.guideReference && (
              <div className={`guide-reference ${run.guideReference.found ? 'found' : 'missing'}`}>
                <span>{run.guideReference.found ? <Check /> : <AlertTriangle />}</span>
                <div>
                  <b>
                    {run.guideReference.found
                      ? 'Dirección del repositorio encontrada y utilizada'
                      : 'No se encontró una dirección en el repositorio'}
                  </b>
                  <small>
                    {run.guideReference.found
                      ? `${run.guideReference.path} aportó ${run.guideReference.highlightCount} ${run.guideReference.highlightCount === 1 ? 'highlight' : 'highlights'} a esta propuesta de ${draft.scenes.length} ${draft.scenes.length === 1 ? 'escena' : 'escenas'}${run.repositoryReference ? ` desde ${run.repositoryReference.label}${repositoryRevision(run.repositoryReference)}` : ''}.`
                      : `No existe ${run.guideReference.path}${run.repositoryReference ? ` en ${run.repositoryReference.label}${repositoryRevision(run.repositoryReference)}` : ''}; esta propuesta se creó a partir del análisis automático del código y la aplicación.`}
                  </small>
                </div>
              </div>
            )}
            <TimingSummary storyboard={draft} />
            <div className="story-fields">
              <label>
                Concepto creativo
                <input
                  value={draft.creativeConcept}
                  onChange={(event) => setDraft({ ...draft, creativeConcept: event.target.value })}
                />
              </label>
              <label>
                Objetivo
                <textarea
                  value={draft.objective}
                  onChange={(event) => setDraft({ ...draft, objective: event.target.value })}
                />
              </label>
              <label>
                Audiencia
                <input
                  value={draft.targetAudience}
                  onChange={(event) => setDraft({ ...draft, targetAudience: event.target.value })}
                />
              </label>
            </div>
            <div className="scenes">
              {draft.scenes.map((s, i) => (
                <article key={s.id}>
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  <div className="scene-editor">
                    <div className="scene-fields">
                      <input
                        aria-label={`Título de escena ${i + 1}`}
                        value={s.title}
                        onChange={(event) =>
                          setDraft(updateScene(draft, i, { title: event.target.value }))
                        }
                      />
                      <textarea
                        aria-label={`Descripción de escena ${i + 1}`}
                        value={s.description}
                        onChange={(event) =>
                          setDraft(updateScene(draft, i, { description: event.target.value }))
                        }
                      />
                      <textarea
                        aria-label={`Intención de escena ${i + 1}`}
                        value={s.rationale}
                        onChange={(event) =>
                          setDraft(updateScene(draft, i, { rationale: event.target.value }))
                        }
                        placeholder="Intención narrativa de la escena"
                      />
                      <textarea
                        aria-label={`Resultado esperado de escena ${i + 1}`}
                        value={s.expectedOutcome}
                        onChange={(event) =>
                          setDraft(updateScene(draft, i, { expectedOutcome: event.target.value }))
                        }
                        placeholder="Qué debería quedar visible al terminar"
                      />
                    </div>
                    <div className="scene-action-summary">
                      <span>{s.startUrl}</span>
                      <small>{s.actions.map(actionLabel).join(' → ')}</small>
                    </div>
                    <div className="scene-edit-actions">
                      <button
                        type="button"
                        className="secondary"
                        disabled={redraft.isPending}
                        onClick={() =>
                          redraft.mutate(
                            `Regenerate only scene “${s.id}”. Its title is “${s.title}”, its intended narrative is “${s.rationale}”, its description is “${s.description}”, and its expected visible result is “${s.expectedOutcome}”. Preserve all other scenes exactly.`,
                          )
                        }
                      >
                        {redraft.isPending ? (
                          <LoaderCircle className="spin" size={16} />
                        ) : (
                          <Sparkles size={16} />
                        )}
                        Actualizar acciones
                      </button>
                      <button
                        type="button"
                        className="secondary scene-delete"
                        disabled={draft.scenes.length === 1 || redraft.isPending}
                        onClick={() => setDraft(removeScene(draft, i))}
                      >
                        <Trash2 size={16} /> Eliminar
                      </button>
                    </div>
                  </div>
                  <label className="scene-duration">
                    Segundos
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={Math.round(s.durationMs / 1000)}
                      onChange={(event) =>
                        setDraft(updateSceneDuration(draft, i, Number(event.target.value)))
                      }
                    />
                  </label>
                </article>
              ))}
            </div>
            <div className="scene-add-control">
              <button
                type="button"
                className={`scene-add-trigger ${addingScene ? 'active' : ''}`}
                aria-label={addingScene ? 'Cerrar nueva escena' : 'Agregar escena'}
                aria-expanded={addingScene}
                onClick={() => setAddingScene((open) => !open)}
              >
                {addingScene ? <X size={22} /> : <Plus size={22} />}
              </button>
            </div>
            <Presence show={addingScene} className="scene-add-presence">
              <div className="scene-add">
                <div>
                  <b>Nueva escena</b>
                  <small>
                    Describí qué parte de la guía o del producto querés incorporar. tobIAs generará
                    únicamente acciones verificables.
                  </small>
                </div>
                <textarea
                  value={newScenePrompt}
                  onChange={(event) => setNewScenePrompt(event.target.value)}
                  placeholder="Ejemplo: mostrá la apertura del cajón y dejá visibles los proyectos actuales."
                  autoFocus
                />
                <button
                  type="button"
                  className="primary"
                  disabled={redraft.isPending || newScenePrompt.trim().length < 3}
                  onClick={() =>
                    redraft.mutate(
                      `Add one new executable scene following this direction: ${newScenePrompt}. Preserve every existing scene exactly.`,
                    )
                  }
                >
                  {redraft.isPending ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Clapperboard size={16} />
                  )}
                  Generar escena
                </button>
              </div>
            </Presence>
            <ErrorNotice error={redraft.error} context="actualizar la propuesta" />
            <div className="approval">
              <button
                className="secondary"
                disabled={action.isPending || redraft.isPending}
                onClick={() => action.mutate('cancel')}
              >
                Cancelar
              </button>
              <button
                className="primary"
                disabled={action.isPending || redraft.isPending}
                onClick={() => action.mutate('approve')}
              >
                {action.isPending ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <Play size={17} />
                )}
                {action.isPending ? 'Procesando…' : 'Aprobar y producir'}
              </button>
            </div>
            <ErrorNotice error={action.error} context="confirmar el storyboard" />
          </div>
        )}
      </Presence>
      <Presence show={complete} className="result-presence">
        <div className="result">
          <video controls src={`/api/runs/${id}/video`} />
          <div>
            <h2>{run.manifest?.assets[0]?.title ?? 'Showcase generado'}</h2>
            <p>{run.manifest?.assets[0]?.description}</p>
            <a className="primary" href={`/api/runs/${id}/video`} download>
              <Download size={17} /> Descargar MP4
            </a>
            <button className="secondary" onClick={again}>
              Crear otro
            </button>
          </div>
        </div>
      </Presence>
      <Presence show={failed} className="retry-presence">
        <button className="primary" onClick={again}>
          Intentar nuevamente
        </button>
      </Presence>
    </section>
  );
}
function repositoryRevision(reference: NonNullable<Run['repositoryReference']>) {
  if (!reference.branch && !reference.commit) return '';
  return ` (${[reference.branch, reference.commit].filter(Boolean).join(' · ')})`;
}
function TimingSummary({ storyboard }: { storyboard: Storyboard }) {
  const sceneSeconds =
    storyboard.scenes.reduce((total, scene) => total + scene.durationMs, 0) / 1000;
  const timing = storyboard.timing;
  const requested = timing?.requestedDurationSeconds ?? storyboard.targetDurationSeconds;
  const planned = timing?.plannedDurationSeconds ?? sceneSeconds;
  const warnings = [
    ...(timing?.warnings ?? []),
    ...(Math.abs(sceneSeconds - planned) > 0.5
      ? [`Las escenas suman ${sceneSeconds.toFixed(1)} s y el plan indica ${planned.toFixed(1)} s.`]
      : []),
  ];
  return (
    <div className={`timing-summary ${warnings.length ? 'warning' : ''}`}>
      <div>
        <span>Propuesta inicial</span>
        <b>{requested.toFixed(1)} s</b>
      </div>
      <div>
        <span>Mínimo necesario</span>
        <b>{(timing?.minimumDurationSeconds ?? sceneSeconds).toFixed(1)} s</b>
      </div>
      <div>
        <span>Duración planificada</span>
        <b>{planned.toFixed(1)} s</b>
      </div>
      {warnings.length > 0 && (
        <ul>
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
function updateScene(storyboard: Storyboard, sceneIndex: number, patch: Partial<Scene>) {
  return {
    ...storyboard,
    scenes: storyboard.scenes.map((scene, index) =>
      index === sceneIndex ? { ...scene, ...patch } : scene,
    ),
  };
}
function removeScene(storyboard: Storyboard, sceneIndex: number) {
  return updateStoryboardScenes(
    storyboard,
    storyboard.scenes.filter((_, index) => index !== sceneIndex),
  );
}
function actionLabel(action: Scene['actions'][number]) {
  if (action.type === 'click') return 'Click';
  if (action.type === 'hover') return 'Hover';
  if (action.type === 'fill') return 'Completar';
  if (action.type === 'waitForVisible') return 'Esperar elemento';
  if (action.type === 'hold') return `Mostrar ${((action.durationMs ?? 0) / 1000).toFixed(1)} s`;
  return action.type;
}
function updateSceneDuration(storyboard: Storyboard, sceneIndex: number, seconds: number) {
  const scenes = storyboard.scenes.map((scene, index) =>
    index === sceneIndex ? { ...scene, durationMs: seconds * 1000 } : scene,
  );
  return updateStoryboardScenes(storyboard, scenes);
}
function updateStoryboardScenes(storyboard: Storyboard, scenes: Scene[]) {
  const plannedDurationSeconds =
    scenes.reduce((total, scene) => total + scene.durationMs, 0) / 1000;
  const requestedDurationSeconds =
    storyboard.timing?.requestedDurationSeconds ?? storyboard.targetDurationSeconds;
  return {
    ...storyboard,
    scenes,
    targetDurationSeconds: plannedDurationSeconds,
    timing: {
      requestedDurationSeconds,
      plannedDurationSeconds,
      minimumDurationSeconds: Math.min(
        storyboard.timing?.minimumDurationSeconds ?? plannedDurationSeconds,
        plannedDurationSeconds,
      ),
      adjusted: plannedDurationSeconds !== requestedDurationSeconds,
      warnings:
        plannedDurationSeconds !== requestedDurationSeconds
          ? [
              `Editaste las escenas a ${plannedDurationSeconds.toFixed(1)} s; el objetivo original era ${requestedDurationSeconds.toFixed(1)} s.`,
            ]
          : [],
    },
  };
}
function Progress({ events, current }: { events: Run['events']; current: string }) {
  return (
    <div className="progress">
      {events.map((e, i) => (
        <div
          className={`progress-item ${i === events.length - 1 && active.has(current) ? 'active' : ''}`}
          key={e.timestamp}
        >
          <span>
            {i === events.length - 1 && active.has(current) ? (
              <LoaderCircle className="spin" size={15} />
            ) : (
              <Check size={15} />
            )}
          </span>
          <div>
            <b>{stageName(e.stage)}</b>
            <small>{e.message}</small>
          </div>
        </div>
      ))}
    </div>
  );
}
function stageName(s: string) {
  return (
    (
      {
        VALIDATING_INPUT: 'Validación',
        ANALYZING_REPOSITORY: 'Análisis del repositorio',
        EXPLORING_APPLICATION: 'Exploración visual',
        GENERATING_STORYBOARD: 'Dirección creativa',
        AWAITING_APPROVAL: 'Aprobación',
        CAPTURING: 'Captura',
        RENDERING: 'Edición y render',
        VALIDATING_OUTPUT: 'Control de calidad',
        COMPLETED: 'Completado',
        FAILED: 'Error',
        CANCELLED: 'Cancelado',
      } as Record<string, string>
    )[s] ?? s
  );
}
function CredentialDialog({
  provider,
  close,
  saved,
}: {
  provider: Provider;
  close: () => void;
  saved: () => void;
}) {
  const [key, setKey] = useState('');
  const [closing, setClosing] = useState(false);
  const requestClose = (after?: () => void) => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      close();
      after?.();
    }, 180);
  };
  const save = useMutation({
    mutationFn: () =>
      json(`/api/providers/${provider.id}/credential`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ apiKey: key }),
      }),
    onSuccess: () => requestClose(saved),
  });
  return (
    <div
      className={`backdrop ${closing ? 'modal-closing' : ''}`}
      onMouseDown={(e) => e.target === e.currentTarget && requestClose()}
    >
      <div className="dialog">
        <button className="close" onClick={() => requestClose()}>
          <X />
        </button>
        <div className={`provider-icon ${provider.id}`}>{provider.name.slice(0, 2)}</div>
        <p className="eyebrow">CONEXIÓN DIRECTA</p>
        <h2>Conectar {provider.name}</h2>
        <p>
          Creá una clave en el portal oficial y pegala aquí. La verificaremos antes de guardarla.
        </p>
        <a className="portal" href={provider.keyUrl} target="_blank" rel="noreferrer">
          Abrir portal de {provider.company}
          <ArrowUpRight size={15} />
        </a>
        <label>
          Clave API
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
        <ErrorNotice error={save.error} context={`conectar ${provider.name}`} />
        <button
          className="primary full"
          disabled={save.isPending || key.length < 10}
          onClick={() => save.mutate()}
        >
          <ShieldCheck size={17} /> Verificar y guardar
        </button>
        <small>tobIAs nunca mostrará esta clave nuevamente.</small>
      </div>
    </div>
  );
}
class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

function errorPresentation(error: unknown, context = 'completar la operación') {
  const detail = error instanceof Error ? error.message : String(error);
  const details = error instanceof ApiRequestError ? error.details : [];
  const status = error instanceof ApiRequestError ? error.status : 0;
  if (status === 0) {
    const unavailable = error instanceof ApiRequestError;
    return {
      title: `No pudimos ${context}`,
      detail:
        unavailable && (!detail || detail === 'Failed to fetch')
          ? 'Studio no pudo comunicarse con su servicio local.'
          : detail,
      hint: unavailable
        ? 'Comprobá que tobIAs siga abierto y volvé a intentarlo.'
        : 'Revisá el detalle, corregí la configuración indicada y volvé a intentarlo.',
    };
  }
  if (status === 400)
    return {
      title: `No pudimos ${context}`,
      detail: details.length
        ? `${detail} ${details.join(' · ')}`
        : detail || 'Los datos enviados no fueron aceptados.',
      hint: 'Revisá la selección y la conexión utilizada antes de volver a intentarlo.',
    };
  if (status === 401)
    return {
      title: 'La conexión necesita autorización',
      detail: detail || 'La sesión dejó de ser válida.',
      hint: 'Abrí Configuración, reconectá la cuenta y repetí la operación.',
    };
  if (status === 403)
    return {
      title: 'La operación fue bloqueada',
      detail: detail || 'La cuenta no tiene permiso para realizar esta acción.',
      hint: 'Revisá los permisos de la conexión seleccionada.',
    };
  if (status === 404)
    return {
      title: 'La función solicitada no está disponible',
      detail: detail || 'Studio no encontró el recurso solicitado.',
      hint: 'Reiniciá tobIAs para asegurarte de estar usando la versión más reciente.',
    };
  if (status === 409)
    return {
      title: 'La operación no coincide con el estado actual',
      detail: detail || 'El proceso cambió mientras se realizaba la acción.',
      hint: 'Actualizá la vista y volvé a intentarlo.',
    };
  if (status === 429)
    return {
      title: 'El proveedor está recibiendo demasiadas solicitudes',
      detail: detail || 'Se alcanzó temporalmente el límite de uso.',
      hint: 'Esperá unos instantes y volvé a intentarlo.',
    };
  return {
    title: status >= 500 ? 'El servicio encontró un problema' : `No pudimos ${context}`,
    detail: detail || `La solicitud terminó con HTTP ${status}.`,
    hint:
      status >= 500
        ? 'Volvé a intentarlo. Si continúa, reiniciá tobIAs.'
        : 'Revisá los datos e intentá nuevamente.',
  };
}

function ErrorNotice({ error, context }: { error: unknown; context?: string }) {
  const message = errorPresentation(error, context);
  return (
    <Presence show={Boolean(error)} className="error-presence">
      <div className="error-notice" role="alert">
        <AlertTriangle size={19} />
        <div>
          <b>{message.title}</b>
          <span>{message.detail}</span>
          <small>{message.hint}</small>
        </div>
      </div>
    </Presence>
  );
}

async function json<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { cache: 'no-store', ...init });
  } catch (error) {
    throw new ApiRequestError(
      error instanceof Error ? error.message : 'Studio no pudo comunicarse con su servicio local.',
      0,
      url,
    );
  }
  const raw = await r.text();
  let data: Record<string, unknown>;
  try {
    data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    throw new ApiRequestError(
      r.ok
        ? 'Esta instalación web no incluye el servicio local de tobIAs. Abrí Studio desde la aplicación de escritorio o ejecutá `pnpm studio`.'
        : `El servicio devolvió una respuesta no válida (HTTP ${r.status}).`,
      r.status,
      url,
    );
  }
  if (!r.ok) {
    const detail = String(data.message ?? data.error ?? '').trim();
    throw new ApiRequestError(
      detail && !/^bad request$/i.test(detail)
        ? detail
        : r.status === 400
          ? 'El servicio rechazó los datos enviados.'
          : `La solicitud terminó con HTTP ${r.status}.`,
      r.status,
      url,
      Array.isArray(data.details)
        ? data.details.filter((item): item is string => typeof item === 'string')
        : [],
    );
  }
  return data as T;
}
class StudioErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Studio UI error', error, info.componentStack);
  }
  render() {
    return this.state.error ? (
      <main>
        <section className="wizard recovery">
          <p className="eyebrow">ERROR DE INTERFAZ</p>
          <h1>Studio encontró un problema.</h1>
          <ErrorNotice error={this.state.error} context="mostrar la interfaz" />
          <button className="primary" onClick={() => location.reload()}>
            Recargar Studio
          </button>
        </section>
      </main>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StudioErrorBoundary>
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>
    </StudioErrorBoundary>
  </React.StrictMode>,
);
