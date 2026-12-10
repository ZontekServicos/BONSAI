/**
 * Databook para a equipe: fila de validações (o aluno diz que domina → o
 * professor confirma no tatame), currículo por graduação (o gestor edita e liga
 * a trava de graduação) e vídeos de demonstração da academia.
 */
import { useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, Check, Hourglass, Pencil, Plus, ShieldAlert } from "lucide-react";
import type {
  DatabookConfig,
  Midia,
  Modalidade,
  RequisitoTipo,
  Tecnica,
  ValidacaoPendente,
} from "../types/contract";
import { MODALIDADES } from "../types/contract";
import {
  CATEGORIAS_SUGERIDAS,
  REQUISITO_ROTULO,
  graduacoesDa,
  rotuloGraduacao,
} from "../lib/databook";
import { api, errorMessage } from "../lib/api";
import { Card, Loading, Notice, labels, useResource } from "./ui";
import { Avatar } from "./Perfil";
import { DatabookAluno, EnviarVideo, NotaProfessor, Player } from "./Databook";

type Aba = "validacoes" | "curriculo" | "demonstracoes";
const ABAS: { id: Aba; rotulo: string }[] = [
  { id: "validacoes", rotulo: "Validações" },
  { id: "curriculo", rotulo: "Currículo" },
  { id: "demonstracoes", rotulo: "Demonstrações" },
];
const BOTAO =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold whitespace-nowrap";
const BOTAO_SECUNDARIO = `${BOTAO} border border-accent/25 text-text-main transition hover:border-accent/60 disabled:opacity-50`;
const CAMPO =
  "w-full min-w-0 rounded-xl border border-accent/20 bg-background/60 px-3 py-2.5 text-sm text-text-main transition focus-visible:outline-0 focus-visible:halo-focus";

const haQuanto = (iso: string) => {
  const dias = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return dias <= 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`;
};

export function DatabookEquipe({ gestor }: { gestor: boolean }) {
  const [aba, setAba] = useState<Aba>("validacoes");
  const [aluno, setAluno] = useState<{ id: string; nome: string }>();
  if (aluno)
    return (
      <div className="grid gap-5">
        <button
          type="button"
          className="secondary justify-self-start"
          onClick={() => setAluno(undefined)}
        >
          <ArrowLeft size={16} aria-hidden="true" className="mr-1.5 inline" /> Voltar ao Databook
        </button>
        <DatabookAluno alunoId={aluno.id} papel="equipe" />
      </div>
    );
  return (
    <div className="grid min-w-0 gap-5">
      <nav
        aria-label="Seções do Databook"
        className="glass flex gap-1 overflow-x-auto rounded-2xl p-1.5"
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
      {aba === "validacoes" && <Validacoes onAbrir={setAluno} />}
      {aba === "curriculo" && <Curriculo gestor={gestor} />}
      {aba === "demonstracoes" && <Demonstracoes />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fila de validação
// ---------------------------------------------------------------------------
function Validacoes({ onAbrir }: { onAbrir: (a: { id: string; nome: string }) => void }) {
  const [revisao, setRevisao] = useState(0);
  const r = useResource<ValidacaoPendente[]>("/databook/validacoes", revisao);
  return (
    <Card title="Aguardando validação">
      <p className="mb-5 text-sm font-light text-text-muted">
        O aluno marcou que domina a técnica. Valide depois de vê-lo executar no tatame, ou devolva
        dizendo o que ajustar.
      </p>
      <Loading {...r} />
      {r.data?.length === 0 && <p className="empty">Nenhuma técnica esperando validação.</p>}
      <ul className="stagger grid gap-3">
        {r.data?.map((v) => (
          <ItemFila
            key={`${v.aluno_id}:${v.tecnica_id}`}
            v={v}
            onAbrir={() => onAbrir({ id: v.aluno_id, nome: v.aluno_nome })}
            onFeito={() => setRevisao((n) => n + 1)}
          />
        ))}
      </ul>
    </Card>
  );
}

function ItemFila({
  v,
  onAbrir,
  onFeito,
}: {
  v: ValidacaoPendente;
  onAbrir: () => void;
  onFeito: () => void;
}) {
  const [nota, setNota] = useState<"" | "validar" | "devolver">("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  async function enviar(observacao: string) {
    setOcupado(true);
    setErro("");
    try {
      await api(
        `/databook/alunos/${v.aluno_id}/tecnicas/${v.tecnica_id}/${nota === "validar" ? "validacao" : "devolucao"}`,
        { method: "POST", body: observacao ? { observacao } : {} },
      );
      onFeito();
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <li className="min-w-0 rounded-2xl border border-warning/30 bg-background/35 p-4 sm:p-5">
      <div className="flex min-w-0 flex-wrap items-center gap-4">
        <Avatar
          nome={v.aluno_nome}
          foto={v.foto_url}
          className="grid size-12 shrink-0 place-items-center rounded-xl border border-accent/15 bg-surface-raised font-display text-lg font-black"
        />
        <div className="min-w-0 flex-1">
          <strong className="block truncate font-display text-xl leading-tight font-black uppercase">
            {v.tecnica_nome}
          </strong>
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs font-light text-text-muted">
            <button
              type="button"
              onClick={onAbrir}
              className="font-bold text-text-main underline-offset-2 hover:underline"
            >
              {v.aluno_nome}
            </button>
            <span>{v.faixa}</span>
            <span>{v.categoria}</span>
            <span className="inline-flex items-center gap-1 text-warning">
              <Hourglass size={12} aria-hidden="true" /> {haQuanto(v.dominado_em)}
            </span>
            {v.vezes_estudada > 0 && <span>estudou {v.vezes_estudada}×</span>}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setNota("validar")} className={`${BOTAO} btn-cta`}>
            <Check size={16} aria-hidden="true" /> Validar
          </button>
          <button type="button" onClick={() => setNota("devolver")} className={BOTAO_SECUNDARIO}>
            Devolver
          </button>
        </div>
      </div>
      {nota && (
        <NotaProfessor
          obrigatoria={nota === "devolver"}
          rotulo={nota === "validar" ? "Confirmar validação" : "Devolver ao aluno"}
          ocupado={ocupado}
          onCancelar={() => setNota("")}
          onEnviar={(o) => void enviar(o)}
        />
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
// Currículo
// ---------------------------------------------------------------------------
const TIPO_SELO: Record<RequisitoTipo, string> = {
  obrigatoria: "border-accent bg-accent text-secondary",
  recomendada: "border-accent/30 text-text-main",
  proibida: "border-primary/50 bg-primary/15 text-text-main",
};

function Curriculo({ gestor }: { gestor: boolean }) {
  const [modalidade, setModalidade] = useState<Modalidade>("jiu_jitsu");
  const graduacoes = graduacoesDa(modalidade);
  const [graduacao, setGraduacao] = useState<string>("todas");
  const [revisao, setRevisao] = useState(0);
  const [editando, setEditando] = useState<Tecnica | "nova" | null>(null);
  const r = useResource<Tecnica[]>(
    `/databook/tecnicas?modalidade=${modalidade}&inativas=1`,
    revisao,
  );
  const cfg = useResource<DatabookConfig>("/databook/config", revisao);
  const recarregar = () => setRevisao((n) => n + 1);
  const lista = useMemo(
    () =>
      (r.data ?? []).filter(
        (t) => graduacao === "todas" || t.requisitos.some((x) => x.graduacao === graduacao),
      ),
    [r.data, graduacao],
  );
  return (
    <div className="grid min-w-0 gap-5">
      <TravaGraduacao cfg={cfg.data} gestor={gestor} onMudou={recarregar} />
      <Card
        title="Currículo de técnicas"
        action={
          gestor && (
            <button type="button" className="primary" onClick={() => setEditando("nova")}>
              <Plus size={16} aria-hidden="true" className="mr-1 inline" /> Nova técnica
            </button>
          )
        }
      >
        <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm">
            Modalidade
            <select
              value={modalidade}
              onChange={(e) => {
                setModalidade(e.target.value as Modalidade);
                setGraduacao("todas");
              }}
              className={CAMPO}
            >
              {MODALIDADES.map((m) => (
                <option key={m} value={m}>
                  {labels[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            Graduação
            <select
              value={graduacao}
              onChange={(e) => setGraduacao(e.target.value)}
              className={CAMPO}
            >
              <option value="todas">Todas as técnicas</option>
              {graduacoes.map((g) => (
                <option key={g} value={g}>
                  {rotuloGraduacao(modalidade, g)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {editando === "nova" && (
          <EditorTecnica
            modalidade={modalidade}
            onFechar={() => setEditando(null)}
            onSalvo={() => {
              setEditando(null);
              recarregar();
            }}
          />
        )}
        <Loading {...r} />
        {r.data && lista.length === 0 && (
          <p className="empty">
            Nenhuma técnica cadastrada{" "}
            {graduacao === "todas" ? "nesta modalidade" : "nesta graduação"}.
          </p>
        )}
        <ul className="grid gap-3">
          {lista.map((t) =>
            editando !== "nova" && editando?.id === t.id ? (
              <li key={t.id}>
                <EditorTecnica
                  modalidade={modalidade}
                  tecnica={t}
                  onFechar={() => setEditando(null)}
                  onSalvo={() => {
                    setEditando(null);
                    recarregar();
                  }}
                />
              </li>
            ) : (
              <li
                key={t.id}
                className={`min-w-0 rounded-2xl border border-accent/8 bg-background/35 p-4 sm:p-5 ${t.ativa ? "" : "opacity-55"}`}
              >
                <div className="flex min-w-0 flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <strong className="block font-bold break-words">
                      {t.nome}
                      {!t.ativa && (
                        <span className="ml-2 text-xs font-light text-text-muted">(inativa)</span>
                      )}
                    </strong>
                    <span className="mt-0.5 block text-xs font-light text-text-muted">
                      {t.categoria}
                      {t.videos > 0 && ` · ${t.videos} vídeo${t.videos > 1 ? "s" : ""}`}
                    </span>
                  </div>
                  {gestor && (
                    <button
                      type="button"
                      onClick={() => setEditando(t)}
                      aria-label={`Editar ${t.nome}`}
                      className="grid size-9 place-items-center rounded-xl text-text-muted transition hover:bg-accent/8 hover:text-text-main"
                    >
                      <Pencil size={16} />
                    </button>
                  )}
                </div>
                {t.requisitos.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {graduacoes
                      .flatMap((g) => t.requisitos.filter((x) => x.graduacao === g))
                      .map((x) => (
                        <li
                          key={x.graduacao}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${TIPO_SELO[x.tipo]}`}
                        >
                          {rotuloGraduacao(modalidade, x.graduacao).replace(/^Faixa /, "")}:{" "}
                          {REQUISITO_ROTULO[x.tipo].toLowerCase()}
                        </li>
                      ))}
                  </ul>
                )}
              </li>
            ),
          )}
        </ul>
      </Card>
    </div>
  );
}

function TravaGraduacao({
  cfg,
  gestor,
  onMudou,
}: {
  cfg?: DatabookConfig;
  gestor: boolean;
  onMudou: () => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  if (!cfg) return null;
  async function alternar() {
    setOcupado(true);
    setErro("");
    try {
      await api("/databook/config", {
        method: "PATCH",
        body: { trava_graduacao: !cfg!.trava_graduacao },
      });
      onMudou();
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section className="glass flex min-w-0 flex-wrap items-center gap-4 rounded-2xl p-5 sm:p-6">
      <ShieldAlert
        size={26}
        aria-hidden="true"
        className={cfg.trava_graduacao ? "text-primary-soft" : "text-text-subtle"}
      />
      <div className="min-w-0 flex-1">
        <strong className="block font-display text-xl font-black uppercase">
          Trava de graduação {cfg.trava_graduacao ? "ligada" : "desligada"}
        </strong>
        <p className="mt-1 text-sm font-light text-text-muted">
          Ligada, a troca de faixa ou nível só é registrada quando todas as técnicas obrigatórias da
          graduação atual estão validadas. O gestor pode liberar exceções (ex.: aluno vindo de outra
          academia).
        </p>
      </div>
      {gestor && (
        <button
          type="button"
          role="switch"
          aria-checked={cfg.trava_graduacao}
          disabled={ocupado}
          onClick={() => void alternar()}
          className={cfg.trava_graduacao ? BOTAO_SECUNDARIO : `${BOTAO} btn-cta`}
        >
          {cfg.trava_graduacao ? "Desligar trava" : "Ligar trava"}
        </button>
      )}
      <Notice error={erro} />
    </section>
  );
}

function EditorTecnica({
  modalidade,
  tecnica,
  onFechar,
  onSalvo,
}: {
  modalidade: Modalidade;
  tecnica?: Tecnica;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const graduacoes = graduacoesDa(modalidade);
  const [requisitos, setRequisitos] = useState<Record<string, RequisitoTipo | "">>(() =>
    Object.fromEntries(tecnica?.requisitos.map((x) => [x.graduacao, x.tipo]) ?? []),
  );
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  async function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const descricao = String(f.get("descricao") ?? "").trim();
    const body = {
      nome: String(f.get("nome") ?? "").trim(),
      categoria: String(f.get("categoria") ?? "").trim(),
      descricao: descricao || null,
      requisitos: Object.entries(requisitos)
        .filter(([, tipo]) => tipo)
        .map(([graduacao, tipo]) => ({ graduacao, tipo })),
      ...(tecnica ? { ativa: f.get("ativa") === "on" } : { modalidade }),
    };
    setOcupado(true);
    setErro("");
    try {
      await api(tecnica ? `/databook/tecnicas/${tecnica.id}` : "/databook/tecnicas", {
        method: tecnica ? "PATCH" : "POST",
        body,
      });
      onSalvo();
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <form onSubmit={salvar} className="glass mb-4 grid gap-4 rounded-2xl p-5">
      <strong className="font-display text-xl font-black uppercase">
        {tecnica ? `Editar ${tecnica.nome}` : `Nova técnica · ${labels[modalidade]}`}
      </strong>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm">
          Nome
          <input
            name="nome"
            defaultValue={tecnica?.nome}
            required
            minLength={2}
            maxLength={80}
            className={CAMPO}
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          Categoria
          <input
            name="categoria"
            list="categorias-tecnica"
            defaultValue={tecnica?.categoria}
            required
            minLength={2}
            maxLength={40}
            className={CAMPO}
          />
          <datalist id="categorias-tecnica">
            {CATEGORIAS_SUGERIDAS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>
      <label className="grid gap-1.5 text-sm">
        Descrição (opcional)
        <textarea
          name="descricao"
          defaultValue={tecnica?.descricao ?? ""}
          rows={2}
          maxLength={2000}
          className={CAMPO}
        />
      </label>
      <fieldset className="min-w-0">
        <legend className="text-sm">Em cada graduação, esta técnica é:</legend>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {graduacoes.map((g) => (
            <label
              key={g}
              className="flex min-w-0 items-center justify-between gap-2 rounded-xl bg-background/45 px-3 py-2 text-sm"
            >
              <span className="truncate">{rotuloGraduacao(modalidade, g)}</span>
              <select
                value={requisitos[g] ?? ""}
                onChange={(e) =>
                  setRequisitos({ ...requisitos, [g]: e.target.value as RequisitoTipo | "" })
                }
                className="min-w-0 rounded-lg border border-accent/15 bg-background px-2 py-1 text-xs"
              >
                <option value="">—</option>
                <option value="obrigatoria">Obrigatória</option>
                <option value="recomendada">Recomendada</option>
                <option value="proibida">Proibida</option>
              </select>
            </label>
          ))}
        </div>
      </fieldset>
      {tecnica && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="ativa"
            defaultChecked={tecnica.ativa}
            className="accent-primary"
          />
          Ativa (desmarque para tirar do currículo sem perder o histórico dos alunos)
        </label>
      )}
      {erro && (
        <p role="alert" className="text-sm text-primary-soft">
          {erro}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={ocupado} className={`${BOTAO} btn-cta`}>
          {ocupado ? "Salvando…" : "Salvar técnica"}
        </button>
        <button type="button" onClick={onFechar} className={BOTAO_SECUNDARIO}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Demonstrações da academia
// ---------------------------------------------------------------------------
function Demonstracoes() {
  const [revisao, setRevisao] = useState(0);
  const cfg = useResource<DatabookConfig>("/databook/config");
  const tecnicas = useResource<Tecnica[]>("/databook/tecnicas");
  const r = useResource<Midia[]>("/databook/midias", revisao);
  const [erro, setErro] = useState("");
  const recarregar = () => setRevisao((n) => n + 1);
  if (cfg.data && !cfg.data.videos_disponiveis)
    return (
      <Card title="Demonstrações">
        <p className="text-sm font-light text-text-muted">
          O envio de vídeos ainda não está configurado no servidor. Configure o bucket (variáveis
          S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY) para liberar.
        </p>
      </Card>
    );
  return (
    <div className="grid min-w-0 gap-5">
      <Card title="Nova demonstração">
        <p className="mb-4 text-sm font-light text-text-muted">
          Vídeo curto do golpe, ligado à técnica: aparece para todos os alunos no checklist.
        </p>
        <EnviarVideo
          alunoId={null}
          tecnicas={(tecnicas.data ?? []).map((t) => ({
            id: t.id,
            nome: `${t.nome} (${labels[t.modalidade]})`,
          }))}
          onEnviado={recarregar}
        />
      </Card>
      <Card title="Demonstrações da academia">
        <Notice error={erro} />
        <Loading {...r} />
        {r.data?.length === 0 && <p className="empty">Nenhuma demonstração enviada.</p>}
        <div className="stagger grid gap-4 md:grid-cols-2">
          {r.data?.map((m) => (
            <Player key={m.id} m={m}>
              <button
                type="button"
                className={`${BOTAO_SECUNDARIO} mt-3`}
                onClick={async () => {
                  if (!confirm(`Apagar a demonstração "${m.titulo}"?`)) return;
                  setErro("");
                  try {
                    await api(`/databook/midias/${m.id}`, { method: "DELETE" });
                    recarregar();
                  } catch (e) {
                    setErro(errorMessage(e));
                  }
                }}
              >
                Apagar
              </button>
            </Player>
          ))}
        </div>
      </Card>
    </div>
  );
}
