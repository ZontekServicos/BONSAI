/**
 * Databook do aluno: status de faixa, checklist de técnicas (com validação do
 * professor), técnicas proibidas, registro de treinos, metas e vídeos.
 *
 * Mesma tela para o aluno (papel "aluno": marca estudo, registra treinos) e
 * para a equipe (papel "equipe": valida/devolve técnicas, comenta vídeos). A
 * API aplica as mesmas regras; aqui só se escondem os botões que não valem.
 */
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  BookOpenCheck,
  Check,
  ChevronDown,
  CircleAlert,
  Dumbbell,
  Film,
  Flag,
  Hourglass,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  Databook,
  DatabookConfig,
  EnvioMidia,
  ItemCurriculo,
  Meta,
  Midia,
  Paginated,
  ProgressoTecnica,
  Treino,
} from "../types/contract";
import { MODALIDADE_COM_FAIXA } from "../types/contract";
import {
  RPE_ROTULO,
  STATUS_PROGRESSO_ROTULO,
  TREINO_DIAS_RETROATIVOS,
  VIDEO_MAX_BYTES,
  mimeDoVideo,
  rotuloGraduacao,
} from "../lib/databook";
import { api, errorMessage } from "../lib/api";
import { Card, Loading, Notice, Pager, day, today, useResource } from "./ui";
import { Avatar } from "./Perfil";
import { FaixaVisual, legendaGrau } from "./Faixa";

export type PapelDatabook = "aluno" | "equipe";
type Aba = "geral" | "tecnicas" | "treinos" | "metas" | "videos";
const ABAS: { id: Aba; rotulo: string }[] = [
  { id: "geral", rotulo: "Visão geral" },
  { id: "tecnicas", rotulo: "Técnicas" },
  { id: "treinos", rotulo: "Treinos" },
  { id: "metas", rotulo: "Metas" },
  { id: "videos", rotulo: "Vídeos" },
];

const ROTULO = "block text-[10px] font-bold tracking-[0.18em] text-text-muted uppercase";
const BOTAO =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold whitespace-nowrap";
const BOTAO_SECUNDARIO = `${BOTAO} border border-accent/25 text-text-main transition hover:border-accent/60 disabled:opacity-50`;
const CAMPO =
  "w-full min-w-0 rounded-xl border border-accent/20 bg-background/60 px-3 py-2.5 text-sm text-text-main transition focus-visible:outline-0 focus-visible:halo-focus";

/** Data e hora curtas no fuso da academia. */
const quando = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(new Date(iso));
const mb = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
const diaMenos = (iso: string, dias: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

/** Executa uma ação da API com estado de carregamento e erro locais. */
function useAcao() {
  const [ocupado, setOcupado] = useState("");
  const [erro, setErro] = useState("");
  async function executar(chave: string, fn: () => Promise<unknown>) {
    if (ocupado) return false;
    setOcupado(chave);
    setErro("");
    try {
      await fn();
      return true;
    } catch (e) {
      setErro(errorMessage(e));
      return false;
    } finally {
      setOcupado("");
    }
  }
  return { ocupado, erro, setErro, executar };
}

// ---------------------------------------------------------------------------
// Tela principal
// ---------------------------------------------------------------------------
export function DatabookAluno({
  alunoId,
  papel,
  podeEditarVideos = papel === "equipe",
}: {
  alunoId: string;
  papel: PapelDatabook;
  podeEditarVideos?: boolean;
}) {
  const [aba, setAba] = useState<Aba>("geral");
  const [revisao, setRevisao] = useState(0);
  const d = useResource<Databook>(`/databook/alunos/${alunoId}`, revisao);
  const cfg = useResource<DatabookConfig>("/databook/config");
  const recarregar = () => setRevisao((n) => n + 1);
  return (
    <div className="grid min-w-0 gap-5">
      <nav
        aria-label="Seções do Databook"
        className="glass -mx-1 flex gap-1 overflow-x-auto rounded-2xl p-1.5 [scrollbar-width:none]"
      >
        {ABAS.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-current={aba === a.id ? "page" : undefined}
            onClick={() => setAba(a.id)}
            className={`shrink-0 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
              aba === a.id ? "btn-cta" : "text-text-muted hover:bg-accent/6 hover:text-text-main"
            }`}
          >
            {a.rotulo}
          </button>
        ))}
      </nav>
      <Loading loading={d.loading && !d.data} error={d.error} />
      {d.data && (
        <>
          {aba === "geral" && (
            <VisaoGeral d={d.data} papel={papel} onAba={setAba} onMudou={recarregar} />
          )}
          {aba === "tecnicas" && <Tecnicas d={d.data} papel={papel} onMudou={recarregar} />}
          {aba === "treinos" && <Treinos d={d.data} papel={papel} onMudou={recarregar} />}
          {aba === "metas" && <Metas d={d.data} papel={papel} onMudou={recarregar} />}
          {aba === "videos" && (
            <VideosDoAluno
              d={d.data}
              disponiveis={cfg.data?.videos_disponiveis ?? false}
              papel={papel}
              podeComentar={podeEditarVideos}
            />
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Visão geral: status de faixa → técnicas pendentes → últimos treinos
// ---------------------------------------------------------------------------
function VisaoGeral({
  d,
  papel,
  onAba,
  onMudou,
}: {
  d: Databook;
  papel: PapelDatabook;
  onAba: (a: Aba) => void;
  onMudou: () => void;
}) {
  const pendentes = d.curriculo
    .filter((c) => c.tipo === "obrigatoria" && c.progresso?.status !== "validado")
    .slice(0, 5);
  return (
    <div className="stagger grid min-w-0 gap-5">
      <StatusFaixa d={d} />
      {d.proibidas.length > 0 && <Proibidas d={d} />}
      <Card
        title="Técnicas pendentes"
        action={
          <button type="button" className="secondary" onClick={() => onAba("tecnicas")}>
            Ver currículo
          </button>
        }
      >
        {pendentes.length === 0 ? (
          <Vazio icone={<BookOpenCheck />}>
            {d.curriculo.length
              ? "Todas as técnicas obrigatórias desta graduação estão validadas."
              : "A academia ainda não cadastrou o currículo desta graduação."}
          </Vazio>
        ) : (
          <ul className="grid gap-3">
            {pendentes.map((item) => (
              <TecnicaLinha
                key={item.tecnica.id}
                item={item}
                alunoId={d.aluno.id}
                papel={papel}
                onMudou={onMudou}
              />
            ))}
          </ul>
        )}
      </Card>
      <UltimosTreinos alunoId={d.aluno.id} onVerTodos={() => onAba("treinos")} />
    </div>
  );
}

function StatusFaixa({ d }: { d: Databook }) {
  const r = d.resumo;
  const jj = d.aluno.modalidade === MODALIDADE_COM_FAIXA;
  const pct = r.obrigatorias ? Math.round((100 * r.obrigatorias_validadas) / r.obrigatorias) : 100;
  const faltam = r.obrigatorias - r.obrigatorias_validadas;
  return (
    <section className="glass shimmer relative isolate overflow-hidden rounded-2xl p-6 sm:p-8">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 -z-10 size-72 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-primary)_22%,transparent),transparent_65%)]"
      />
      <div className="flex min-w-0 flex-wrap items-center gap-5">
        <Avatar
          nome={d.aluno.nome}
          foto={d.aluno.foto_url}
          className="grid size-16 shrink-0 place-items-center rounded-2xl border border-accent/15 bg-surface-raised font-display text-2xl font-black text-text-main"
        />
        <div className="min-w-0 flex-1">
          <span className={ROTULO}>Status de faixa</span>
          <h2 className="mt-1 truncate font-display text-3xl leading-none font-black tracking-tight uppercase sm:text-4xl">
            {d.graduacao ? rotuloGraduacao(d.aluno.modalidade, d.graduacao) : d.aluno.faixa}
          </h2>
          <p className="mt-1.5 text-sm font-light text-text-muted">
            {d.aluno.nome}
            {jj && ` · ${legendaGrau(d.aluno.graduacao_nivel)}`}
          </p>
        </div>
      </div>
      {jj && (
        <div className="mt-5">
          <FaixaVisual faixa={d.aluno.faixa} graus={d.aluno.graduacao_nivel} />
        </div>
      )}

      <div className="mt-7">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <span className={ROTULO}>Currículo da graduação</span>
          <span className="font-display text-2xl leading-none font-black">
            {r.obrigatorias_validadas}/{r.obrigatorias}
            <small className="ml-1.5 font-sans text-xs font-light text-text-muted">
              obrigatórias
            </small>
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Técnicas obrigatórias validadas"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="mt-3 h-2.5 overflow-hidden rounded-full bg-background/70 ring-1 ring-accent/10"
        >
          <span
            className="block h-full rounded-full bg-[linear-gradient(90deg,var(--color-primary-deep),var(--color-primary))] transition-[width] duration-700"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {r.apto_graduacao ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-extrabold text-secondary">
              <Check size={14} aria-hidden="true" /> Currículo completo
            </span>
          ) : (
            <span className="text-text-muted">
              Falta{faltam > 1 ? "m" : ""} <strong className="text-text-main">{faltam}</strong>{" "}
              técnica
              {faltam > 1 ? "s" : ""} obrigatória{faltam > 1 ? "s" : ""} validada
              {faltam > 1 ? "s" : ""}.
            </span>
          )}
          {r.trava_graduacao && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 px-3 py-1 text-xs font-bold text-primary-soft">
              <ShieldAlert size={13} aria-hidden="true" /> Trava de graduação ativa
            </span>
          )}
        </p>
      </div>

      <dl className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Numero
          rotulo="Aguardando validação"
          valor={r.aguardando_validacao}
          destaque={r.aguardando_validacao > 0}
        />
        <Numero rotulo="Presenças (30 dias)" valor={r.presencas_30d} />
        <Numero rotulo="Treinos registrados" valor={r.treinos_30d} />
        <Numero
          rotulo="RPE médio"
          valor={r.rpe_medio_30d == null ? "—" : r.rpe_medio_30d.toLocaleString("pt-BR")}
        />
      </dl>
    </section>
  );
}

function Numero({
  rotulo,
  valor,
  destaque = false,
}: {
  rotulo: string;
  valor: ReactNode;
  destaque?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-accent/8 bg-background/45 px-4 py-3.5">
      <dt className="truncate text-[10px] font-light tracking-[0.16em] text-text-muted uppercase">
        {rotulo}
      </dt>
      <dd
        className={`mt-1.5 font-display text-3xl leading-none font-black ${destaque ? "text-warning" : ""}`}
      >
        {valor}
      </dd>
    </div>
  );
}

function Proibidas({ d }: { d: Databook }) {
  return (
    <section
      aria-labelledby="titulo-proibidas"
      className="rounded-2xl border border-primary/45 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--color-primary)_12%,transparent),transparent_60%)] p-6 shadow-[inset_3px_0_0_var(--color-primary)] backdrop-blur-md"
    >
      <h2
        id="titulo-proibidas"
        className="flex items-center gap-2.5 font-display text-2xl font-black tracking-tight uppercase"
      >
        <ShieldAlert size={22} className="text-primary-soft" aria-hidden="true" />
        Atenção: proibidas na sua graduação
      </h2>
      <p className="mt-1.5 text-sm font-light text-text-muted">
        Não execute em treino nem em competição. Na dúvida, pergunte ao professor.
      </p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {d.proibidas.map((t) => (
          <li
            key={t.id}
            title={t.descricao ?? undefined}
            className="rounded-full border border-primary/35 bg-primary/10 px-3 py-1.5 text-xs font-bold text-text-main"
          >
            {t.nome}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Vazio({ icone, children }: { icone: ReactNode; children: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 py-8 text-center text-sm font-light text-text-muted [&>svg]:size-8 [&>svg]:text-text-subtle">
      {icone}
      <p className="max-w-sm">{children}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Técnicas (checklist)
// ---------------------------------------------------------------------------
type Filtro = "pendentes" | "aguardando" | "validadas" | "todas";
const FILTROS: { id: Filtro; rotulo: string; vale: (p: ProgressoTecnica | null) => boolean }[] = [
  { id: "pendentes", rotulo: "Pendentes", vale: (p) => !p || p.status === "estudando" },
  { id: "aguardando", rotulo: "Aguardando validação", vale: (p) => p?.status === "dominado" },
  { id: "validadas", rotulo: "Validadas", vale: (p) => p?.status === "validado" },
  { id: "todas", rotulo: "Todas", vale: () => true },
];

function Tecnicas({
  d,
  papel,
  onMudou,
}: {
  d: Databook;
  papel: PapelDatabook;
  onMudou: () => void;
}) {
  const [filtro, setFiltro] = useState<Filtro>(
    papel === "equipe" && d.resumo.aguardando_validacao > 0 ? "aguardando" : "pendentes",
  );
  const f = FILTROS.find((x) => x.id === filtro)!;
  const grupos = useMemo(() => {
    const m = new Map<string, ItemCurriculo[]>();
    for (const item of d.curriculo.filter((c) => f.vale(c.progresso)))
      m.set(item.tecnica.categoria, [...(m.get(item.tecnica.categoria) ?? []), item]);
    return [...m];
  }, [d, f]);
  return (
    <div className="grid min-w-0 gap-5">
      <div role="group" aria-label="Filtrar técnicas" className="flex flex-wrap gap-2">
        {FILTROS.map((x) => {
          const n = d.curriculo.filter((c) => x.vale(c.progresso)).length;
          return (
            <button
              key={x.id}
              type="button"
              aria-pressed={filtro === x.id}
              onClick={() => setFiltro(x.id)}
              className={`rounded-full border px-4 py-2 text-xs font-bold transition ${
                filtro === x.id
                  ? "border-accent bg-accent text-secondary"
                  : "border-accent/20 text-text-muted hover:border-accent/50 hover:text-text-main"
              }`}
            >
              {x.rotulo} <span className="ml-1 opacity-70">{n}</span>
            </button>
          );
        })}
      </div>
      {grupos.length === 0 && (
        <div className="glass rounded-2xl">
          <Vazio icone={<BookOpenCheck />}>
            {d.curriculo.length
              ? "Nenhuma técnica neste filtro."
              : "A academia ainda não cadastrou o currículo desta graduação."}
          </Vazio>
        </div>
      )}
      {grupos.map(([categoria, itens]) => (
        <Card key={categoria} title={categoria}>
          <ul className="stagger grid gap-3">
            {itens.map((item) => (
              <TecnicaLinha
                key={item.tecnica.id}
                item={item}
                alunoId={d.aluno.id}
                papel={papel}
                onMudou={onMudou}
              />
            ))}
          </ul>
        </Card>
      ))}
      {d.proibidas.length > 0 && <Proibidas d={d} />}
    </div>
  );
}

const SELO: Record<string, string> = {
  estudando: "border-accent/25 text-text-muted",
  dominado: "border-warning/60 text-warning",
  validado: "border-accent bg-accent text-secondary",
};

function TecnicaLinha({
  item,
  alunoId,
  papel,
  onMudou,
}: {
  item: ItemCurriculo;
  alunoId: string;
  papel: PapelDatabook;
  onMudou: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [nota, setNota] = useState<"" | "validar" | "devolver">("");
  const { ocupado, erro, executar } = useAcao();
  const p = item.progresso;
  const base = `/databook/alunos/${alunoId}/tecnicas/${item.tecnica.id}`;
  const agir = async (chave: string, path: string, method: string, body?: unknown) => {
    if (await executar(chave, () => api(path, { method, body }))) {
      setNota("");
      onMudou();
    }
  };
  return (
    <li
      className={`rounded-2xl border bg-background/35 p-4 transition sm:p-5 ${
        p?.status === "dominado" ? "border-warning/35" : "border-accent/8"
      }`}
    >
      <div className="flex min-w-0 flex-wrap items-start gap-3">
        <button
          type="button"
          onClick={() => setAberto(!aberto)}
          aria-expanded={aberto}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`mt-0.5 shrink-0 text-text-subtle transition ${aberto ? "rotate-180" : ""}`}
          />
          <span className="min-w-0">
            <strong className="block font-bold break-words">{item.tecnica.nome}</strong>
            <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs font-light text-text-muted">
              <span className={item.tipo === "obrigatoria" ? "font-bold text-text-main" : ""}>
                {item.tipo === "obrigatoria" ? "Obrigatória" : "Recomendada"}
              </span>
              {p && p.vezes_estudada > 0 && (
                <span>
                  Estudada {p.vezes_estudada}× · última em {day(p.ultimo_estudo!)}
                </span>
              )}
              {item.videos > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Film size={12} aria-hidden="true" /> {item.videos} vídeo
                  {item.videos > 1 ? "s" : ""}
                </span>
              )}
            </span>
          </span>
        </button>
        {p && (
          <span
            className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-extrabold ${SELO[p.status]}`}
          >
            {STATUS_PROGRESSO_ROTULO[p.status]}
          </span>
        )}
      </div>

      {p?.observacao_professor && (
        <p className="mt-3 rounded-xl border-l-2 border-primary bg-primary/8 px-3 py-2 text-sm">
          <span className="font-bold">Professor:</span> {p.observacao_professor}
        </p>
      )}
      {p?.status === "validado" && (
        <p className="mt-2 text-xs font-light text-text-muted">
          Validada{p.validado_por_nome ? ` por ${p.validado_por_nome}` : ""} em{" "}
          {quando(p.validado_em!)}.
        </p>
      )}

      {aberto && (
        <div className="mt-4 grid gap-4 border-t border-accent/8 pt-4">
          <p className="text-sm font-light text-text-muted">
            {item.tecnica.descricao ?? "Sem descrição cadastrada."}
          </p>
          {item.videos > 0 && <VideosDaTecnica tecnicaId={item.tecnica.id} />}
        </div>
      )}

      {/* Ações */}
      <div className="mt-4 flex flex-wrap gap-2">
        {papel === "aluno" && p?.status !== "validado" && (
          <>
            <button
              type="button"
              disabled={!!ocupado}
              onClick={() => agir("estudo", `${base}/estudo`, "POST")}
              className={BOTAO_SECUNDARIO}
            >
              <Dumbbell size={16} aria-hidden="true" />
              {ocupado === "estudo" ? "Registrando…" : "Estudei hoje"}
            </button>
            {p?.status === "dominado" ? (
              <button
                type="button"
                disabled={!!ocupado}
                onClick={() => agir("volta", base, "PUT", { status: "estudando" })}
                className={BOTAO_SECUNDARIO}
              >
                <Hourglass size={16} aria-hidden="true" /> Voltar a estudar
              </button>
            ) : (
              <button
                type="button"
                disabled={!!ocupado}
                onClick={() => agir("domino", base, "PUT", { status: "dominado" })}
                className={`${BOTAO} btn-cta`}
              >
                <Check size={16} aria-hidden="true" />
                {ocupado === "domino" ? "Enviando…" : "Já domino"}
              </button>
            )}
          </>
        )}
        {papel === "equipe" && (
          <>
            {p?.status !== "validado" && (
              <button
                type="button"
                disabled={!!ocupado}
                onClick={() => setNota(nota === "validar" ? "" : "validar")}
                className={`${BOTAO} btn-cta`}
              >
                <Check size={16} aria-hidden="true" /> Validar
              </button>
            )}
            {p && (
              <button
                type="button"
                disabled={!!ocupado}
                onClick={() => setNota(nota === "devolver" ? "" : "devolver")}
                className={BOTAO_SECUNDARIO}
              >
                {p.status === "validado" ? "Revogar validação" : "Devolver com ajuste"}
              </button>
            )}
          </>
        )}
      </div>
      {nota && (
        <NotaProfessor
          obrigatoria={nota === "devolver"}
          rotulo={nota === "validar" ? "Confirmar validação" : "Devolver ao aluno"}
          ocupado={!!ocupado}
          onCancelar={() => setNota("")}
          onEnviar={(observacao) =>
            agir(
              nota,
              `${base}/${nota === "validar" ? "validacao" : "devolucao"}`,
              "POST",
              observacao ? { observacao } : {},
            )
          }
        />
      )}
      {papel === "aluno" && p?.status === "dominado" && (
        <p className="mt-3 inline-flex items-center gap-2 text-xs font-light text-warning">
          <Hourglass size={14} aria-hidden="true" /> O professor vai validar depois de ver você no
          tatame.
        </p>
      )}
      {erro && (
        <p role="alert" className="mt-3 text-sm text-primary-soft">
          {erro}
        </p>
      )}
    </li>
  );
}

/** Recado do professor (obrigatório ao devolver: dizer o que ajustar). */
export function NotaProfessor({
  obrigatoria,
  rotulo,
  ocupado,
  onEnviar,
  onCancelar,
}: {
  obrigatoria: boolean;
  rotulo: string;
  ocupado: boolean;
  onEnviar: (nota: string) => void;
  onCancelar: () => void;
}) {
  const [texto, setTexto] = useState("");
  return (
    <form
      className="mt-3 grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar(texto.trim());
      }}
    >
      <label className="grid gap-1.5 text-sm">
        {obrigatoria ? "O que o aluno precisa ajustar?" : "Recado ao aluno (opcional)"}
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          required={obrigatoria}
          maxLength={500}
          rows={2}
          className={CAMPO}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={ocupado} className={`${BOTAO} btn-cta`}>
          {ocupado ? "Salvando…" : rotulo}
        </button>
        <button type="button" onClick={onCancelar} className={BOTAO_SECUNDARIO}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function VideosDaTecnica({ tecnicaId }: { tecnicaId: string }) {
  const r = useResource<Midia[]>(`/databook/midias?tecnica_id=${tecnicaId}`);
  return (
    <div>
      <span className={ROTULO}>Demonstrações da academia</span>
      <Loading {...r} />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {r.data?.map((m) => (
          <Player key={m.id} m={m} />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Treinos
// ---------------------------------------------------------------------------
function intensidade(rpe: number) {
  if (rpe >= 8) return "border-primary/60 bg-primary/15 text-text-main";
  if (rpe >= 5) return "border-accent/30 text-text-main";
  return "border-accent/15 text-text-muted";
}

function UltimosTreinos({ alunoId, onVerTodos }: { alunoId: string; onVerTodos: () => void }) {
  const r = useResource<Paginated<Treino>>(`/databook/alunos/${alunoId}/treinos?page_size=3`);
  return (
    <Card
      title="Últimos treinos"
      action={
        <button type="button" className="secondary" onClick={onVerTodos}>
          Registro completo
        </button>
      }
    >
      <Loading {...r} />
      {r.data?.data.length === 0 && (
        <Vazio icone={<Dumbbell />}>Nenhum treino registrado ainda.</Vazio>
      )}
      <ul className="grid gap-3">
        {r.data?.data.map((t) => (
          <CartaoTreino key={t.id} t={t} />
        ))}
      </ul>
    </Card>
  );
}

function CartaoTreino({ t, onApagar }: { t: Treino; onApagar?: () => void }) {
  return (
    <li className="min-w-0 rounded-2xl border border-accent/8 bg-background/35 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <strong className="font-display text-xl leading-none font-black">{day(t.data)}</strong>
        <span
          className={`rounded-full border px-3 py-1 text-[11px] font-extrabold ${intensidade(t.rpe)}`}
        >
          RPE {t.rpe} · {RPE_ROTULO[t.rpe]}
        </span>
        {t.duracao_min && (
          <span className="text-xs font-light text-text-muted">{t.duracao_min} min</span>
        )}
        {onApagar && (
          <button
            type="button"
            onClick={onApagar}
            aria-label={`Apagar treino de ${day(t.data)}`}
            className="ml-auto grid size-9 place-items-center rounded-xl text-text-muted transition hover:bg-primary/15 hover:text-text-main"
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {t.tecnicas.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {t.tecnicas.map((x) => (
            <li key={x.id} className="rounded-full bg-accent/8 px-2.5 py-1 text-[11px] font-bold">
              {x.nome}
            </li>
          ))}
        </ul>
      )}
      {t.anotacoes && (
        <p className="mt-3 text-sm font-light whitespace-pre-line text-text-muted">{t.anotacoes}</p>
      )}
    </li>
  );
}

function Treinos({
  d,
  papel,
  onMudou,
}: {
  d: Databook;
  papel: PapelDatabook;
  onMudou: () => void;
}) {
  const [pagina, setPagina] = useState(1);
  const [revisao, setRevisao] = useState(0);
  const r = useResource<Paginated<Treino>>(
    `/databook/alunos/${d.aluno.id}/treinos?page=${pagina}`,
    revisao,
  );
  const { erro, executar } = useAcao();
  const mudou = () => {
    setRevisao((n) => n + 1);
    onMudou();
  };
  return (
    <div className="grid min-w-0 gap-5">
      {papel === "aluno" && <NovoTreino d={d} onCriado={mudou} />}
      <Card title={papel === "aluno" ? "Meu registro de evolução" : "Registro de evolução"}>
        <Notice error={erro} />
        <Loading {...r} />
        {r.data?.data.length === 0 && (
          <Vazio icone={<Dumbbell />}>
            {papel === "aluno"
              ? "Registre o primeiro treino: o esforço (RPE) e o que você aprendeu."
              : "O aluno ainda não registrou treinos."}
          </Vazio>
        )}
        <ul className="stagger grid gap-3">
          {r.data?.data.map((t) => (
            <CartaoTreino
              key={t.id}
              t={t}
              onApagar={
                papel === "aluno"
                  ? () =>
                      void executar(t.id, async () => {
                        if (!confirm(`Apagar o treino de ${day(t.data)}?`)) return;
                        await api(`/databook/alunos/${d.aluno.id}/treinos/${t.id}`, {
                          method: "DELETE",
                        });
                        mudou();
                      })
                  : undefined
              }
            />
          ))}
        </ul>
        {(r.data?.total ?? 0) > 20 && (
          <Pager page={pagina} total={r.data?.total ?? 0} onPage={setPagina} />
        )}
      </Card>
    </div>
  );
}

function NovoTreino({ d, onCriado }: { d: Databook; onCriado: () => void }) {
  const hoje = today();
  const [rpe, setRpe] = useState(6);
  const [tecnicas, setTecnicas] = useState<string[]>([]);
  const [chave, setChave] = useState(0);
  const { ocupado, erro, executar } = useAcao();
  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const duracao = String(f.get("duracao") ?? "").trim();
    const anotacoes = String(f.get("anotacoes") ?? "").trim();
    const ok = await executar("salvar", () =>
      api(`/databook/alunos/${d.aluno.id}/treinos`, {
        method: "POST",
        body: {
          data: f.get("data"),
          rpe,
          duracao_min: duracao ? Number(duracao) : null,
          anotacoes: anotacoes || null,
          tecnicas,
        },
      }),
    );
    if (ok) {
      setTecnicas([]);
      setRpe(6);
      setChave((n) => n + 1);
      onCriado();
    }
  }
  const alternar = (id: string) =>
    setTecnicas((l) =>
      l.includes(id) ? l.filter((x) => x !== id) : l.length >= 10 ? l : [...l, id],
    );
  return (
    <Card title="Registrar treino">
      <form key={chave} onSubmit={salvar} className="grid gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            Data
            <input
              name="data"
              type="date"
              defaultValue={hoje}
              max={hoje}
              min={diaMenos(hoje, TREINO_DIAS_RETROATIVOS)}
              required
              className={CAMPO}
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            Duração (minutos)
            <input
              name="duracao"
              type="number"
              min={1}
              max={600}
              inputMode="numeric"
              className={CAMPO}
            />
          </label>
        </div>
        <label className="grid gap-2 text-sm">
          <span className="flex flex-wrap items-baseline justify-between gap-2">
            Intensidade (RPE)
            <strong className="font-display text-2xl leading-none font-black">
              {rpe}{" "}
              <small className="font-sans text-xs font-light text-text-muted">
                {RPE_ROTULO[rpe]}
              </small>
            </strong>
          </span>
          <input
            type="range"
            min={1}
            max={10}
            value={rpe}
            onChange={(e) => setRpe(Number(e.target.value))}
            aria-valuetext={`${rpe}: ${RPE_ROTULO[rpe]}`}
            className="w-full accent-primary"
          />
        </label>
        {d.curriculo.length > 0 && (
          <fieldset className="min-w-0">
            <legend className="text-sm">Técnicas treinadas (contam como estudadas)</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {d.curriculo.map((c) => {
                const marcado = tecnicas.includes(c.tecnica.id);
                return (
                  <button
                    key={c.tecnica.id}
                    type="button"
                    aria-pressed={marcado}
                    onClick={() => alternar(c.tecnica.id)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                      marcado
                        ? "border-primary bg-primary/20 text-text-main"
                        : "border-accent/15 text-text-muted hover:border-accent/40"
                    }`}
                  >
                    {c.tecnica.nome}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        <label className="grid gap-1.5 text-sm">
          O que você aprendeu hoje?
          <textarea name="anotacoes" rows={3} maxLength={2000} className={CAMPO} />
        </label>
        {erro && (
          <p role="alert" className="text-sm text-primary-soft">
            {erro}
          </p>
        )}
        <button
          type="submit"
          disabled={!!ocupado}
          className={`${BOTAO} btn-cta justify-self-start`}
        >
          {ocupado ? "Salvando…" : "Salvar treino"}
        </button>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Metas
// ---------------------------------------------------------------------------
function Metas({ d, papel, onMudou }: { d: Databook; papel: PapelDatabook; onMudou: () => void }) {
  const [revisao, setRevisao] = useState(0);
  const r = useResource<Meta[]>(`/databook/alunos/${d.aluno.id}/metas`, revisao);
  const mudou = () => {
    setRevisao((n) => n + 1);
    onMudou();
  };
  const ativas = r.data?.filter((m) => m.status === "ativa") ?? [];
  const outras = r.data?.filter((m) => m.status !== "ativa") ?? [];
  return (
    <div className="grid min-w-0 gap-5">
      <NovaMeta d={d} papel={papel} onCriada={mudou} />
      <Card title="Metas ativas">
        <Loading {...r} />
        {r.data && ativas.length === 0 && (
          <Vazio icone={<Flag />}>
            Nenhuma meta ativa. Defina um objetivo e acompanhe a evolução mês a mês.
          </Vazio>
        )}
        <ul className="stagger grid gap-4">
          {ativas.map((m) => (
            <CartaoMeta key={m.id} m={m} alunoId={d.aluno.id} onMudou={mudou} />
          ))}
        </ul>
      </Card>
      {outras.length > 0 && (
        <Card title="Concluídas e arquivadas">
          <ul className="grid gap-4">
            {outras.map((m) => (
              <CartaoMeta key={m.id} m={m} alunoId={d.aluno.id} onMudou={mudou} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function NovaMeta({
  d,
  papel,
  onCriada,
}: {
  d: Databook;
  papel: PapelDatabook;
  onCriada: () => void;
}) {
  const [chave, setChave] = useState(0);
  const { ocupado, erro, executar } = useAcao();
  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const texto = (k: string) => String(f.get(k) ?? "").trim() || null;
    const ok = await executar("meta", () =>
      api(`/databook/alunos/${d.aluno.id}/metas`, {
        method: "POST",
        body: {
          titulo: texto("titulo"),
          descricao: texto("descricao"),
          tecnica_id: texto("tecnica_id"),
          prazo: texto("prazo"),
        },
      }),
    );
    if (ok) {
      setChave((n) => n + 1);
      onCriada();
    }
  }
  return (
    <Card title={papel === "aluno" ? "Nova meta" : "Definir meta para o aluno"}>
      <form key={chave} onSubmit={salvar} className="grid gap-4">
        <label className="grid gap-1.5 text-sm">
          Objetivo
          <input
            name="titulo"
            required
            minLength={3}
            maxLength={120}
            placeholder="Ex.: melhorar a entrada da baiana"
            className={CAMPO}
          />
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            Técnica ligada (opcional)
            <select name="tecnica_id" defaultValue="" className={CAMPO}>
              <option value="">Nenhuma</option>
              {d.curriculo.map((c) => (
                <option key={c.tecnica.id} value={c.tecnica.id}>
                  {c.tecnica.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            Prazo (opcional)
            <input name="prazo" type="date" min={today()} className={CAMPO} />
          </label>
        </div>
        <label className="grid gap-1.5 text-sm">
          Como saber que chegou lá? (opcional)
          <textarea name="descricao" rows={2} maxLength={1000} className={CAMPO} />
        </label>
        {erro && (
          <p role="alert" className="text-sm text-primary-soft">
            {erro}
          </p>
        )}
        <button
          type="submit"
          disabled={!!ocupado}
          className={`${BOTAO} btn-cta justify-self-start`}
        >
          {ocupado ? "Salvando…" : "Criar meta"}
        </button>
      </form>
    </Card>
  );
}

function CartaoMeta({ m, alunoId, onMudou }: { m: Meta; alunoId: string; onMudou: () => void }) {
  const [registrando, setRegistrando] = useState(false);
  const [progresso, setProgresso] = useState(m.progresso);
  const [nota, setNota] = useState("");
  const { ocupado, erro, executar } = useAcao();
  const base = `/databook/alunos/${alunoId}/metas/${m.id}`;
  const ativa = m.status === "ativa";
  async function registrar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      await executar("registro", () =>
        api(`${base}/registros`, {
          method: "POST",
          body: { progresso, nota: nota.trim() || null },
        }),
      )
    ) {
      setRegistrando(false);
      setNota("");
      onMudou();
    }
  }
  const status = async (s: Meta["status"]) => {
    if (await executar(s, () => api(base, { method: "PATCH", body: { status: s } }))) onMudou();
  };
  return (
    <li
      className={`min-w-0 rounded-2xl border border-accent/8 bg-background/35 p-5 ${ativa ? "" : "opacity-75"}`}
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <strong className="block text-base font-extrabold break-words">{m.titulo}</strong>
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs font-light text-text-muted">
            {m.tecnica && <span>{m.tecnica.nome}</span>}
            {m.prazo && <span>Prazo {day(m.prazo)}</span>}
            {m.criada_por_nome && <span>Definida por {m.criada_por_nome}</span>}
            {m.status === "concluida" && m.concluida_em && (
              <span>Concluída em {quando(m.concluida_em)}</span>
            )}
            {m.status === "arquivada" && <span>Arquivada</span>}
          </span>
        </div>
        <strong className="font-display text-3xl leading-none font-black">{m.progresso}%</strong>
      </div>
      {m.descricao && <p className="mt-3 text-sm font-light text-text-muted">{m.descricao}</p>}
      <div
        role="progressbar"
        aria-label={`Progresso de ${m.titulo}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={m.progresso}
        className="mt-4 h-2 overflow-hidden rounded-full bg-background/70 ring-1 ring-accent/10"
      >
        <span
          className={`block h-full rounded-full transition-[width] duration-700 ${
            m.status === "concluida"
              ? "bg-accent"
              : "bg-[linear-gradient(90deg,var(--color-primary-deep),var(--color-primary))]"
          }`}
          style={{ width: `${m.progresso}%` }}
        />
      </div>
      {m.registros.length > 0 && (
        <ol className="mt-4 grid gap-2 border-l border-accent/10 pl-4">
          {m.registros.slice(0, 4).map((r) => (
            <li key={r.id} className="text-xs font-light text-text-muted">
              <strong className="font-bold text-text-main">{r.progresso}%</strong> ·{" "}
              {quando(r.created_at)}
              {r.registrado_por_nome && ` · ${r.registrado_por_nome}`}
              {r.nota && <span className="mt-0.5 block text-text-main">{r.nota}</span>}
            </li>
          ))}
        </ol>
      )}
      {registrando && ativa && (
        <form onSubmit={registrar} className="mt-4 grid gap-3">
          <label className="grid gap-2 text-sm">
            <span className="flex justify-between">
              Onde está agora? <strong>{progresso}%</strong>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={progresso}
              onChange={(e) => setProgresso(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            Nota (opcional)
            <input
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              maxLength={500}
              className={CAMPO}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!!ocupado} className={`${BOTAO} btn-cta`}>
              {progresso === 100 ? "Concluir meta" : "Registrar evolução"}
            </button>
            <button
              type="button"
              onClick={() => setRegistrando(false)}
              className={BOTAO_SECUNDARIO}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
      {!registrando && (
        <div className="mt-4 flex flex-wrap gap-2">
          {ativa ? (
            <>
              <button
                type="button"
                onClick={() => setRegistrando(true)}
                className={`${BOTAO} btn-cta`}
              >
                Registrar evolução
              </button>
              <button
                type="button"
                disabled={!!ocupado}
                onClick={() => status("arquivada")}
                className={BOTAO_SECUNDARIO}
              >
                Arquivar
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!!ocupado}
              onClick={() => status("ativa")}
              className={BOTAO_SECUNDARIO}
            >
              Reabrir
            </button>
          )}
        </div>
      )}
      {erro && (
        <p role="alert" className="mt-3 text-sm text-primary-soft">
          {erro}
        </p>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Vídeos
// ---------------------------------------------------------------------------
/** PUT direto no bucket, com progresso (fetch não informa progresso de envio). */
function enviarAoBucket(
  upload: EnvioMidia["upload"],
  arquivo: Blob,
  onProgresso: (fracao: number) => void,
) {
  return new Promise<void>((ok, falha) => {
    const x = new XMLHttpRequest();
    x.open(upload.method, upload.url);
    for (const [k, v] of Object.entries(upload.headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgresso(e.loaded / e.total);
    };
    x.onload = () =>
      x.status >= 200 && x.status < 300
        ? ok()
        : falha(new Error(`O armazenamento recusou o vídeo (${x.status}).`));
    x.onerror = () => falha(new Error("Falha de conexão durante o envio do vídeo."));
    x.send(arquivo);
  });
}

/** Envio de vídeo: do aluno (alunoId) ou demonstração da academia (null). */
export function EnviarVideo({
  alunoId,
  tecnicas,
  onEnviado,
}: {
  alunoId: string | null;
  tecnicas: { id: string; nome: string }[];
  onEnviado: () => void;
}) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [chave, setChave] = useState(0);
  const { erro, setErro, executar } = useAcao();
  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (!arquivo) return;
    const mime = mimeDoVideo(arquivo);
    if (!mime) return setErro("Use um vídeo MP4, WebM ou MOV.");
    if (arquivo.size > VIDEO_MAX_BYTES)
      return setErro(
        `Vídeo de ${mb(arquivo.size)}: o limite é ${mb(VIDEO_MAX_BYTES)}. Corte um trecho mais curto.`,
      );
    const ok = await executar("enviar", async () => {
      setProgresso(0);
      try {
        const envio = await api<EnvioMidia>("/databook/midias", {
          method: "POST",
          body: {
            aluno_id: alunoId,
            tecnica_id: String(f.get("tecnica_id") ?? "") || null,
            titulo: String(f.get("titulo") ?? "").trim(),
            mime,
            tamanho: arquivo.size,
          },
        });
        await enviarAoBucket(envio.upload, new Blob([arquivo], { type: mime }), setProgresso);
        await api(`/databook/midias/${envio.midia_id}/confirmar`, { method: "POST" });
      } finally {
        setProgresso(null);
      }
    });
    if (ok) {
      setArquivo(null);
      setChave((n) => n + 1);
      onEnviado();
    }
  }
  return (
    <form key={chave} onSubmit={enviar} className="grid gap-4">
      <label className="grid cursor-pointer justify-items-center gap-2 rounded-2xl border border-dashed border-accent/25 bg-background/35 px-4 py-8 text-center transition hover:border-primary/60">
        <Upload size={26} aria-hidden="true" className="text-primary-soft" />
        <span className="text-sm font-bold">{arquivo ? arquivo.name : "Escolher vídeo"}</span>
        <span className="text-xs font-light text-text-muted">
          {arquivo ? mb(arquivo.size) : `MP4, WebM ou MOV · até ${mb(VIDEO_MAX_BYTES)}`}
        </span>
        <input
          type="file"
          accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov"
          required
          className="sr-only"
          onChange={(e) => {
            setErro("");
            setArquivo(e.target.files?.[0] ?? null);
          }}
        />
      </label>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm">
          Título
          <input name="titulo" required minLength={2} maxLength={120} className={CAMPO} />
        </label>
        <label className="grid gap-1.5 text-sm">
          Técnica (opcional)
          <select name="tecnica_id" defaultValue="" className={CAMPO}>
            <option value="">Nenhuma</option>
            {tecnicas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </select>
        </label>
      </div>
      {progresso !== null && (
        <div
          role="progressbar"
          aria-label="Envio do vídeo"
          aria-valuenow={Math.round(progresso * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-2 overflow-hidden rounded-full bg-background/70 ring-1 ring-accent/10">
            <span
              className="block h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${progresso * 100}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-text-muted">Enviando… {Math.round(progresso * 100)}%</p>
        </div>
      )}
      {erro && (
        <p role="alert" className="flex items-start gap-2 text-sm text-primary-soft">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {erro}
        </p>
      )}
      <button
        type="submit"
        disabled={progresso !== null || !arquivo}
        className={`${BOTAO} btn-cta justify-self-start`}
      >
        <Upload size={16} aria-hidden="true" /> Enviar vídeo
      </button>
    </form>
  );
}

export function Player({ m, children }: { m: Midia; children?: ReactNode }) {
  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-accent/8 bg-background/40">
      <video
        src={m.url}
        controls
        playsInline
        preload="metadata"
        className="aspect-video w-full bg-secondary object-contain"
      />
      <div className="p-4">
        <strong className="block break-words">{m.titulo}</strong>
        <span className="mt-1 flex flex-wrap gap-x-3 text-xs font-light text-text-muted">
          {m.tecnica && <span>{m.tecnica.nome}</span>}
          <span>{quando(m.created_at)}</span>
          {m.enviado_por_nome && <span>por {m.enviado_por_nome}</span>}
        </span>
        {children}
      </div>
    </article>
  );
}

function VideosDoAluno({
  d,
  disponiveis,
  papel,
  podeComentar,
}: {
  d: Databook;
  disponiveis: boolean;
  papel: PapelDatabook;
  podeComentar: boolean;
}) {
  const [revisao, setRevisao] = useState(0);
  const r = useResource<Midia[]>(`/databook/alunos/${d.aluno.id}/midias`, revisao);
  const recarregar = () => setRevisao((n) => n + 1);
  if (!disponiveis)
    return (
      <Card title="Vídeos">
        <Vazio icone={<Film />}>O envio de vídeos ainda não foi configurado pela academia.</Vazio>
      </Card>
    );
  return (
    <div className="grid min-w-0 gap-5">
      <Card title={papel === "aluno" ? "Enviar minha execução" : "Enviar vídeo para o aluno"}>
        <p className="mb-4 text-sm font-light text-text-muted">
          Grave um trecho curto da técnica: o professor assiste e deixa o comentário aqui.
        </p>
        <EnviarVideo
          alunoId={d.aluno.id}
          tecnicas={d.curriculo.map((c) => c.tecnica)}
          onEnviado={recarregar}
        />
      </Card>
      <Card title={papel === "aluno" ? "Meus vídeos" : "Vídeos do aluno"}>
        <Loading {...r} />
        {r.data?.length === 0 && <Vazio icone={<Film />}>Nenhum vídeo enviado ainda.</Vazio>}
        <div className="stagger grid gap-4 md:grid-cols-2">
          {r.data?.map((m) => (
            <VideoComFeedback key={m.id} m={m} podeComentar={podeComentar} onMudou={recarregar} />
          ))}
        </div>
      </Card>
    </div>
  );
}

function VideoComFeedback({
  m,
  podeComentar,
  onMudou,
}: {
  m: Midia;
  podeComentar: boolean;
  onMudou: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(m.feedback ?? "");
  const { ocupado, erro, executar } = useAcao();
  return (
    <Player m={m}>
      {m.feedback && !editando && (
        <p className="mt-3 rounded-xl border-l-2 border-primary bg-primary/8 px-3 py-2 text-sm">
          <span className="font-bold">{m.feedback_por_nome ?? "Professor"}:</span> {m.feedback}
        </p>
      )}
      {editando && (
        <form
          className="mt-3 grid gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await executar("feedback", () =>
                api(`/databook/midias/${m.id}/feedback`, {
                  method: "PATCH",
                  body: { feedback: texto.trim() || null },
                }),
              )
            ) {
              setEditando(false);
              onMudou();
            }
          }}
        >
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={3}
            maxLength={2000}
            className={CAMPO}
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!!ocupado} className={`${BOTAO} btn-cta`}>
              Salvar comentário
            </button>
            <button type="button" onClick={() => setEditando(false)} className={BOTAO_SECUNDARIO}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {podeComentar && !editando && (
          <button type="button" onClick={() => setEditando(true)} className={BOTAO_SECUNDARIO}>
            {m.feedback ? "Editar comentário" : "Comentar"}
          </button>
        )}
        <button
          type="button"
          disabled={!!ocupado}
          onClick={() =>
            void executar("apagar", async () => {
              if (!confirm(`Apagar o vídeo "${m.titulo}"?`)) return;
              await api(`/databook/midias/${m.id}`, { method: "DELETE" });
              onMudou();
            })
          }
          className={BOTAO_SECUNDARIO}
        >
          <Trash2 size={15} aria-hidden="true" /> Apagar
        </button>
      </div>
      {erro && (
        <p role="alert" className="mt-2 text-sm text-primary-soft">
          {erro}
        </p>
      )}
    </Player>
  );
}
