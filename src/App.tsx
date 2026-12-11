import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import {
  LayoutDashboard,
  Users,
  LogOut,
  Menu,
  X,
  Wallet,
  ShoppingBag,
  ClipboardCheck,
  BookOpenCheck,
  KeyRound,
  Eye,
  EyeOff,
  UserRound,
  LockKeyhole,
  ChevronRight,
  LoaderCircle,
  GraduationCap,
  CircleAlert,
  ShieldCheck,
  Store as StoreIcon,
  UsersRound,
  Trophy,
} from "lucide-react";
import { DEMO_ACCOUNTS, type DemoProfile } from "./lib/demo-accounts";

// Só no `vite dev` e com VITE_DEMO_LOGIN=true. No build de produção vira `false`
// e o bloco de demonstração (com as credenciais) é eliminado do bundle.
const DEMO_LOGIN_ENABLED = import.meta.env.DEV && import.meta.env.VITE_DEMO_LOGIN === "true";
import { Emblema, Logo, NOME_ESCOLA, Wordmark, useScrolled } from "./components/Logo";
import type { User, UserRole } from "./types/contract";
import { api, login, logout, refresh, errorMessage, streamPresence } from "./lib/api";
import { Card, Form, Notice } from "./components/ui";
import { AvisoCookies, LinksLegais, rotaLegal } from "./components/Consentimento";

// Telas do sistema: cada módulo vira um arquivo à parte, baixado só quando o
// perfil precisa dele. O login abre sem trazer financeiro, estoque, turmas…
// (no celular, menos JavaScript para baixar e interpretar na abertura).
const telas = {
  academy: () => import("./components/Academy"),
  operations: () => import("./components/Operations"),
  mensalidades: () => import("./components/PainelMensalidades"),
  member: () => import("./components/Member"),
  loja: () => import("./components/Loja"),
  turmas: () => import("./components/Turmas"),
  campeonatos: () => import("./components/Campeonatos"),
  databook: () => import("./components/Databook"),
  databookEquipe: () => import("./components/DatabookEquipe"),
};
const Dashboard = lazy(() => telas.academy().then((m) => ({ default: m.Dashboard })));
const Students = lazy(() => telas.academy().then((m) => ({ default: m.Students })));
const Presence = lazy(() => telas.academy().then((m) => ({ default: m.Presence })));
const Finance = lazy(() => telas.operations().then((m) => ({ default: m.Finance })));
const Store = lazy(() => telas.operations().then((m) => ({ default: m.Store })));
const Cash = lazy(() => telas.operations().then((m) => ({ default: m.Cash })));
const PainelMensalidades = lazy(() =>
  telas.mensalidades().then((m) => ({ default: m.PainelMensalidades })),
);
const Member = lazy(() => telas.member().then((m) => ({ default: m.Member })));
const Loja = lazy(() => telas.loja().then((m) => ({ default: m.Loja })));
const Turmas = lazy(() => telas.turmas().then((m) => ({ default: m.Turmas })));
const Campeonatos = lazy(() => telas.campeonatos().then((m) => ({ default: m.Campeonatos })));
const DatabookAluno = lazy(() => telas.databook().then((m) => ({ default: m.DatabookAluno })));
const DatabookEquipe = lazy(() =>
  telas.databookEquipe().then((m) => ({ default: m.DatabookEquipe })),
);
/** Módulos de cada perfil, pré-carregados com o navegador ocioso após o login. */
const TELAS_DO_PERFIL: Record<UserRole, (keyof typeof telas)[]> = {
  aluno: ["member", "databook", "loja", "campeonatos"],
  professor: ["academy", "databookEquipe", "mensalidades", "turmas", "campeonatos"],
  admin: ["academy", "operations", "databookEquipe", "turmas", "campeonatos", "loja"],
};
function preCarregar(quais: (keyof typeof telas)[]) {
  const vai = () => quais.forEach((t) => void telas[t]().catch(() => {}));
  if ("requestIdleCallback" in window) window.requestIdleCallback(vai, { timeout: 3000 });
  else setTimeout(vai, 1200);
}

// Termos, Privacidade e Segurança: páginas públicas, carregadas só quando abertas.
const DocumentoLegal = lazy(() => import("./components/Legal"));

// Ficha por convite: página pública, carregada só quando aberta (traz o Zod).
const CadastroPorConvite = lazy(() =>
  import("./components/Cadastro").then((m) => ({ default: m.CadastroPorConvite })),
);

// min-h-screen (100vh) como base; onde houver suporte, 100svh = altura VISÍVEL no
// celular (o 100vh do iOS inclui a área sob a barra do navegador e "estoura" a tela).
const fullHeight = "min-h-screen supports-[height:100svh]:min-h-svh";
const fieldBox =
  "flex h-14 short:h-12 items-center gap-3 rounded-xl border border-accent/30 bg-background/50 px-4 backdrop-blur-md text-text-muted transition duration-300 " +
  "hover:border-accent/60 focus-within:bg-surface/70 focus-within:text-text-main " +
  "focus-within:halo-focus has-[input:disabled]:opacity-60";
const fieldInput =
  "h-full min-w-0 flex-1 bg-transparent text-base text-text-main placeholder:text-text-muted focus-visible:outline-none";

function Login({ onLogin, notice = "" }: { onLogin: (u: User) => void; notice?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const scrolled = useScrolled();
  const formRef = useRef<HTMLFormElement>(null);
  const alert = error || notice;
  // Enquanto a pessoa digita, baixa as telas de entrada (painel e carteirinha):
  // assim o painel abre logo depois do login, sem esperar o download.
  useEffect(() => preCarregar(["academy", "member"]), []);
  async function signIn(email: string, password: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onLogin((await login(email.trim(), password)).user);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void signIn(String(f.get("email")), String(f.get("password")));
  }
  function demo(profile: DemoProfile) {
    const { email, password } = DEMO_ACCOUNTS[profile];
    // Preenche os campos para deixar visível qual conta está sendo usada.
    const form = formRef.current;
    if (form) {
      (form.elements.namedItem("email") as HTMLInputElement).value = email;
      (form.elements.namedItem("password") as HTMLInputElement).value = password;
    }
    void signIn(email, password);
  }
  return (
    <main
      className={`relative isolate flex flex-col overflow-x-clip bg-background text-text-main lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(440px,0.9fr)] ${fullHeight}`}
    >
      {/* Arte: fundo esmaecido no mobile, coluna-herói no desktop */}
      <section
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[78vh] overflow-hidden lg:relative lg:z-0 lg:flex lg:h-auto lg:flex-col lg:items-center lg:justify-center lg:gap-[4vh] lg:p-10"
      >
        <div className="absolute -top-1/4 -right-1/3 size-[130vw] rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-primary)_35%,transparent),transparent_62%)] lg:inset-auto lg:top-1/2 lg:left-1/2 lg:size-[70vmin] lg:-translate-1/2" />
        {/* Emblema vetorial: esmaecido atrás do formulário no mobile, herói no desktop. */}
        <Emblema className="absolute -top-[4vh] -right-[30vw] aspect-square w-[100vw] max-w-none opacity-25 sm:-right-[12vw] sm:w-[70vw] lg:static lg:w-[min(32vw,26rem,48vh)] lg:opacity-100 lg:drop-shadow-[0_20px_60px_color-mix(in_srgb,var(--color-primary)_30%,transparent)]" />
        <div className="absolute inset-0 bg-linear-to-b from-background/10 via-background/70 to-background lg:hidden" />
        <div className="relative hidden flex-col items-center gap-5 lg:flex">
          <Wordmark stacked className="text-[clamp(20px,3.6vh,34px)]" />
          <p className="flex items-center gap-3 text-xs font-semibold tracking-[0.35em] text-text-muted uppercase">
            Disciplina <i className="size-1 rounded-full bg-primary" /> Técnica
            <i className="size-1 rounded-full bg-primary" /> Respeito
          </p>
        </div>
      </section>

      {/* Formulário */}
      <section
        className={`relative flex flex-1 flex-col px-4 pt-[env(safe-area-inset-top)] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 lg:border-l lg:border-accent/10 lg:bg-surface/55 lg:px-12 lg:backdrop-blur-xl xl:px-20 ${fullHeight}`}
      >
        <header
          className={`sticky top-0 z-20 -mx-4 shrink-0 px-4 py-3 transition-colors duration-300 sm:-mx-8 sm:px-8 lg:hidden ${
            scrolled ? "border-b border-border bg-background/85 backdrop-blur-md" : ""
          }`}
        >
          <Logo collapsed={scrolled} priority />
        </header>

        {/* flex-1 + justify-center-safe: centraliza quando sobra altura e, quando
            não sobra, alinha ao topo e rola, sem cortar o conteúdo. */}
        <div className="flex flex-1 flex-col justify-center-safe py-6 short:py-4">
          <div className="stagger @container mx-auto w-full max-w-md">
            <header>
              <p className="text-xs font-bold tracking-[0.28em] text-primary-soft uppercase">
                Bem-vindo de volta
              </p>
              {/* Tamanho pela largura do container (cqi): cabe em 1 linha com a fonte da marca;
                se ela não carregar, quebra de forma equilibrada em vez de transbordar. */}
              <h1 className="mt-2 max-w-[calc(100%-0.5rem)] -skew-x-6 font-display text-[clamp(1.9rem,12cqi,3.75rem)] break-words leading-[0.9] font-black tracking-tight text-balance uppercase italic [text-shadow:0_3px_0_color-mix(in_srgb,var(--color-secondary)_70%,transparent)]">
                Acesse sua conta
              </h1>
              <span
                aria-hidden="true"
                className="mt-3 block h-1 w-16 -skew-x-12 rounded-full bg-primary short:mt-2"
              />
              <p className="mt-3 text-[15px] font-light text-text-muted short:mt-2 short:text-sm">
                Entre para gerenciar ou acompanhar sua jornada.
              </p>
            </header>

            <form
              ref={formRef}
              className="mt-8 grid grid-cols-1 gap-5 short:mt-5 short:gap-3.5"
              onSubmit={submit}
            >
              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-text-main short:mb-1.5">
                  Usuário
                </span>
                <span className={fieldBox}>
                  <UserRound size={20} aria-hidden="true" className="shrink-0" />
                  <input
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="Digite seu e-mail"
                    required
                    disabled={busy}
                    className={fieldInput}
                  />
                </span>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-text-main short:mb-1.5">
                  Senha
                </span>
                <span className={fieldBox}>
                  <LockKeyhole size={20} aria-hidden="true" className="shrink-0" />
                  <input
                    name="password"
                    type={visible ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Digite sua senha"
                    required
                    maxLength={128}
                    disabled={busy}
                    className={fieldInput}
                  />
                  <button
                    type="button"
                    onClick={() => setVisible(!visible)}
                    aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
                    aria-pressed={visible}
                    className="-mr-2 grid size-10 shrink-0 place-items-center rounded-full text-text-muted transition hover:bg-surface-raised hover:text-text-main focus-visible:outline-primary"
                  >
                    {visible ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </span>
              </label>

              {alert && (
                <div
                  role="alert"
                  className="flex animate-alert-in items-start gap-3 rounded-2xl border border-danger/70 bg-danger-strong/20 px-4 py-3.5 shadow-[inset_3px_0_0_var(--color-danger),0_10px_30px_-12px_color-mix(in_srgb,var(--color-primary)_40%,transparent)] backdrop-blur-sm short:py-3"
                >
                  <CircleAlert
                    size={20}
                    strokeWidth={2.25}
                    aria-hidden="true"
                    className="mt-px shrink-0 text-danger"
                  />
                  <div className="min-w-0 text-sm leading-snug">
                    <p className="font-semibold text-text-main">
                      {error ? "Não foi possível entrar" : "Serviço indisponível"}
                    </p>
                    <p className="mt-0.5 break-words text-text-muted">{alert}</p>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="group mt-1 inline-flex h-14 w-full short:h-12 items-center justify-center gap-2 rounded-xl btn-cta text-lg font-extrabold tracking-wide text-on-primary focus-visible:outline-primary"
              >
                {busy ? (
                  <>
                    <LoaderCircle size={20} className="animate-spin" aria-hidden="true" />
                    Entrando…
                  </>
                ) : (
                  <>
                    Entrar
                    <ChevronRight
                      size={22}
                      strokeWidth={2.5}
                      aria-hidden="true"
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </>
                )}
              </button>
            </form>

            <p className="mt-6 text-center text-[13px] leading-relaxed text-text-muted short:mt-4">
              Use o e-mail e a senha cadastrados pela academia.
            </p>
            {/* LGPD: os documentos abrem antes do login, em páginas públicas. */}
            <p className="mt-4 text-center text-xs leading-relaxed text-text-muted short:mt-3">
              Ao entrar, você concorda com os Termos de Uso e a Política de Privacidade.
            </p>
            <LinksLegais className="mt-1.5" />

            {DEMO_LOGIN_ENABLED && (
              <section aria-labelledby="demo-title" className="mt-6 short:mt-4">
                <div className="flex items-center gap-3">
                  <span className="h-px flex-1 bg-linear-to-r from-transparent to-primary/40" />
                  <h2
                    id="demo-title"
                    className="text-[11px] font-semibold tracking-[0.25em] text-text-muted uppercase"
                  >
                    Acesso de demonstração
                  </h2>
                  <span className="h-px flex-1 bg-linear-to-l from-transparent to-primary/40" />
                </div>
                <div className="mt-4 flex justify-center gap-3">
                  {(
                    [
                      ["gestor", "Gestor", ShieldCheck],
                      ["professor", "Professor", GraduationCap],
                      ["aluno", "Aluno", UserRound],
                    ] as const
                  ).map(([profile, label, Icon]) => (
                    <button
                      key={profile}
                      type="button"
                      disabled={busy}
                      onClick={() => demo(profile)}
                      className="inline-flex h-10 items-center gap-2 rounded-full border border-border-strong bg-surface/85 px-5 text-sm font-semibold text-text-main transition hover:border-primary hover:bg-primary/10 hover:text-text-main focus-visible:outline-primary"
                    >
                      <Icon size={16} aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-center text-[11px] text-text-muted short:hidden">
                  Visível só no ambiente de desenvolvimento · contas criadas por{" "}
                  <code className="text-text-muted">pnpm demo:seed</code>
                </p>
              </section>
            )}
          </div>
        </div>

        <small className="block shrink-0 pt-2 text-center text-[11px] tracking-[0.2em] text-text-muted uppercase">
          {NOME_ESCOLA} · {new Date().getFullYear()}
        </small>
      </section>
    </main>
  );
}
type View =
  | "dashboard"
  | "loja"
  | "students"
  | "databook"
  | "presence"
  | "turmas"
  | "campeonatos"
  | "finance"
  | "store"
  | "cash"
  | "password";
const items = [
  { id: "dashboard", label: "Visão geral", icon: LayoutDashboard },
  { id: "loja", label: "Loja", icon: StoreIcon },
  { id: "students", label: "Alunos", icon: Users },
  { id: "databook", label: "Databook", icon: BookOpenCheck },
  { id: "presence", label: "Presença", icon: ClipboardCheck },
  { id: "turmas", label: "Turmas", icon: UsersRound },
  { id: "campeonatos", label: "Campeonatos", icon: Trophy },
  { id: "finance", label: "Mensalidades", icon: Wallet },
  { id: "store", label: "Loja e estoque", icon: ShoppingBag },
  { id: "cash", label: "Fluxo de caixa", icon: Wallet },
  { id: "password", label: "Minha senha", icon: KeyRound },
] as const;
/** Telas por papel; a primeira é a inicial. A API aplica o mesmo RBAC. */
const VIEWS: Record<UserRole, View[]> = {
  admin: [
    "dashboard",
    "students",
    "databook",
    "presence",
    "turmas",
    "campeonatos",
    "finance",
    "store",
    "cash",
    "password",
  ],
  professor: ["students", "databook", "presence", "campeonatos", "finance", "password"],
  aluno: ["dashboard", "databook", "loja", "campeonatos", "password"],
};
const ROLE_LABEL: Record<UserRole, string> = {
  admin: "Administrador",
  professor: "Professor",
  aluno: "Aluno",
};
const SUBTITLE: Record<UserRole, string> = {
  admin: "Sua academia, sob controle.",
  professor: "Seus alunos e o tatame, em dia.",
  aluno: "Acompanhe sua evolução dentro e fora do tatame.",
};
export default function App() {
  return (
    <>
      <Rotas />
      <AvisoCookies />
    </>
  );
}
function Rotas() {
  const legal = rotaLegal(window.location.pathname);
  if (legal)
    return (
      <Suspense fallback={<main className="min-h-dvh bg-background" />}>
        <DocumentoLegal rota={legal} />
      </Suspense>
    );
  // /cadastro?token=… não depende de login: o convite é a credencial.
  if (window.location.pathname.replace(/\/$/, "") === "/cadastro")
    return (
      <Suspense fallback={<main className="min-h-dvh bg-background" />}>
        <CadastroPorConvite />
      </Suspense>
    );
  return <Painel />;
}
function Painel() {
  const [user, setUser] = useState<User | null>(null);
  const [starting, setStarting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [view, setView] = useState<View>("dashboard");
  const [menu, setMenu] = useState(false);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState("");
  const [exiting, setExiting] = useState(false);
  useEffect(() => {
    let active = true;
    refresh()
      .then((v) => {
        if (active) setUser(v.user);
      })
      .catch((e) => {
        if (active && !(e instanceof Error && "status" in e && e.status === 401))
          setBootError(errorMessage(e));
      })
      .finally(() => {
        if (active) setStarting(false);
      });
    const expired = () => {
      setUser(null);
      setView("dashboard");
    };
    window.addEventListener("bonsai:unauthorized", expired);
    return () => {
      active = false;
      window.removeEventListener("bonsai:unauthorized", expired);
    };
  }, []);
  // Com a sessão definida, baixa em segundo plano as telas deste perfil.
  useEffect(() => {
    if (user) preCarregar(TELAS_DO_PERFIL[user.role]);
  }, [user?.role]);
  useEffect(() => {
    if (!user || user.role === "aluno") return;
    const controller = new AbortController();
    void streamPresence(controller.signal, () => setTick((n) => n + 1));
    return () => controller.abort();
  }, [user?.id, user?.role]);
  async function exit() {
    setExiting(true);
    setError("");
    try {
      await logout();
      setUser(null);
      setView("dashboard");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setExiting(false);
    }
  }
  if (starting)
    return (
      <main
        role="status"
        className="grid min-h-dvh place-content-center justify-items-center gap-8 bg-background px-4 text-text-main"
      >
        <Logo
          variant="full"
          stacked
          priority
          className="animate-pulse motion-reduce:animate-none"
        />
        <p className="text-sm tracking-[0.2em] text-text-muted uppercase">Conectando à academia…</p>
      </main>
    );
  if (!user)
    return (
      <Login
        notice={bootError}
        onLogin={(u) => {
          setUser(u);
          setError("");
          setBootError("");
        }}
      />
    );
  const allowed = VIEWS[user.role];
  // Tela fora do papel (ex.: "dashboard" após login de professor) cai na inicial.
  const current = allowed.includes(view) ? view : allowed[0];
  const nav = items.filter((i) => allowed.includes(i.id));
  // Home do aluno: sem título de página; o logo da escola e a carteirinha logo abaixo.
  const homeAluno = user.role === "aluno" && current === "dashboard";
  const title =
    user.role === "aluno" && current === "databook"
      ? "Meu Databook"
      : items.find((i) => i.id === current)?.label;
  return (
    <div className="app">
      <button
        className={`shade ${menu ? "show" : ""}`}
        onClick={() => setMenu(false)}
        aria-label="Fechar menu"
      />
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <div className="side-top">
          <Logo variant="compact" />
          <button onClick={() => setMenu(false)} aria-label="Fechar menu">
            <X />
          </button>
        </div>
        <nav>
          <p>MENU PRINCIPAL</p>
          {nav.map((i) => (
            <button
              key={i.id}
              className={current === i.id ? "active" : ""}
              onClick={() => {
                setView(i.id);
                setMenu(false);
              }}
            >
              <i.icon size={19} />
              {user.role === "aluno" && i.id === "dashboard"
                ? "Minha carteirinha"
                : user.role === "aluno" && i.id === "databook"
                  ? "Meu Databook"
                  : i.label}
            </button>
          ))}
        </nav>
        <div className="profile">
          <div>{user.nome[0]}</div>
          <span>
            <strong>{user.nome}</strong>
            <small>{ROLE_LABEL[user.role]}</small>
          </span>
          <button disabled={exiting} onClick={() => void exit()} aria-label="Sair">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <main className="page">
        <header
          // `!`: .page-header (CSS legado fora de camada) já define margin-bottom
          className={`page-header ${homeAluno ? "mb-5! min-[951px]:mb-0!" : ""}`}
        >
          <div className="title-wrap">
            <button className="menu" onClick={() => setMenu(true)} aria-label="Abrir menu">
              <Menu />
            </button>
            {homeAluno ? (
              <>
                {/* no desktop o logo já está na barra lateral */}
                <Logo priority className="min-[951px]:hidden" />
                <h1 className="sr-only">Minha carteirinha</h1>
              </>
            ) : (
              <>
                <Logo variant="icon" className="min-[951px]:hidden" />
                <div>
                  <h1>{title}</h1>
                  <p>
                    {current === "loja"
                      ? "Equipamentos e produtos da academia. Pedido direto pelo WhatsApp."
                      : current === "databook"
                        ? user.role === "aluno"
                          ? "Suas técnicas, treinos, metas e vídeos, rumo à próxima graduação."
                          : "Técnicas validadas no tatame, currículo da academia e vídeos."
                        : current === "campeonatos"
                          ? user.role === "aluno"
                            ? "Competições abertas para a sua faixa e idade."
                            : "Eventos, categorias e inscrições dos alunos."
                          : SUBTITLE[user.role]}
                  </p>
                </div>
              </>
            )}
          </div>
        </header>
        <Notice error={error} />
        <Suspense
          fallback={
            <p role="status" className="py-12 text-center text-sm font-light text-text-muted">
              Carregando…
            </p>
          }
        >
          {current === "password" ? (
            <Card title="Alterar senha">
              <p>Após a alteração, entre novamente em todos os dispositivos.</p>
              <Form
                fields={[
                  { name: "senha_atual", label: "Senha atual", type: "password" },
                  { name: "nova_senha", label: "Nova senha", type: "password" },
                ]}
                onSubmit={async (b) => {
                  await api("/auth/senha", { method: "PATCH", body: b });
                  setUser(null);
                  setView("dashboard");
                }}
              />
            </Card>
          ) : current === "loja" ? (
            <Loja />
          ) : current === "campeonatos" ? (
            <Campeonatos role={user.role} />
          ) : current === "databook" ? (
            user.role === "aluno" ? (
              <DatabookAluno alunoId={user.id} papel="aluno" podeEditarVideos={false} />
            ) : (
              <DatabookEquipe gestor={user.role === "admin"} />
            )
          ) : user.role === "aluno" ? (
            <Member onDatabook={() => setView("databook")} />
          ) : (
            <>
              {current === "dashboard" && <Dashboard tick={tick} />}
              {current === "students" && <Students canManage={user.role === "admin"} />}
              {current === "presence" && (
                <Presence tick={tick} podeEditarTurma={user.role === "admin"} />
              )}
              {current === "turmas" && <Turmas />}
              {current === "finance" &&
                (user.role === "admin" ? <Finance /> : <PainelMensalidades tick={tick} />)}
              {current === "store" && <Store />}
              {current === "cash" && <Cash />}
            </>
          )}
        </Suspense>
      </main>
    </div>
  );
}
