/**
 * Campeonatos (0012).
 *   Equipe (gestor e professor): eventos, categorias e inscritos; confirma,
 *   marca pago e cancela inscrições. Apagar evento: só o gestor.
 *   Aluno: só os próximos eventos em que é elegível (faixa/nível, gênero e
 *   idade no ano do evento), com as categorias dele; inscreve-se e cancela.
 * A elegibilidade é decidida pela API (GET /campeonatos); aqui é só exibição.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ExternalLink,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import type {
  Campeonato,
  CampeonatoAluno,
  CampeonatoDetalhe,
  CategoriaCampeonato,
  InscricaoStatus,
  UserRole,
} from "../types/contract";
import { NIVEIS_TECNICOS, NIVEL_ROTULO } from "../types/contract";
import { FAIXAS_CATEGORIA, FAIXA_ROTULO, type FaixaCategoria } from "../lib/faixas";
import { api, errorMessage } from "../lib/api";
import {
  Card,
  Form,
  Loading,
  Notice,
  Table,
  day,
  labels,
  modalities,
  useResource,
  type Field,
} from "./ui";

// ---- Textos de categoria (equipe e aluno leem igual) ----
export function requisitoTexto(k: Pick<CategoriaCampeonato, "faixa" | "nivel">) {
  if (k.faixa) return `Faixa ${FAIXA_ROTULO[k.faixa as FaixaCategoria].toLowerCase()}`;
  if (k.nivel) return NIVEL_ROTULO[k.nivel];
  return "Qualquer faixa ou nível";
}
export function idadeTexto(k: Pick<CategoriaCampeonato, "idade_minima" | "idade_maxima">) {
  const { idade_minima: a, idade_maxima: b } = k;
  if (a != null && b != null) return a === b ? `${a} anos` : `${a} a ${b} anos`;
  if (a != null) return `${a} anos ou mais`;
  if (b != null) return `até ${b} anos`;
  return "Qualquer idade";
}
const kg = (v: string) => `${Number(v).toLocaleString("pt-BR")} kg`;
export function pesoTexto(k: Pick<CategoriaCampeonato, "peso_minimo" | "peso_maximo">) {
  const { peso_minimo: a, peso_maximo: b } = k;
  if (a && b) return `${kg(a)} a ${kg(b)}`;
  if (a) return `acima de ${kg(a)}`;
  if (b) return `até ${kg(b)}`;
  return null;
}
const generoTexto = (g: CategoriaCampeonato["genero"]) =>
  g === "masculino" ? "Masculino" : g === "feminino" ? "Feminino" : "Aberta";
const vagasTexto = (k: Pick<CategoriaCampeonato, "vagas" | "inscritos">) =>
  k.vagas == null ? `${k.inscritos} inscrito(s)` : `${k.inscritos}/${k.vagas} vagas`;
const prazoTexto = (c: Pick<Campeonato, "data_limite_inscricao" | "inscricoes_abertas">) =>
  !c.inscricoes_abertas
    ? "Inscrições encerradas"
    : c.data_limite_inscricao
      ? `Inscrições até ${day(c.data_limite_inscricao)}`
      : "Inscrições abertas até a véspera";

const STATUS_ROTULO: Record<InscricaoStatus, string> = {
  pendente: "Pendente",
  confirmada: "Confirmada",
  cancelada: "Cancelada",
};
function Chip({
  children,
  tom = "neutro",
}: {
  children: ReactNode;
  tom?: "neutro" | "ok" | "alerta";
}) {
  const cor = {
    neutro: "border-border-strong text-text-muted",
    ok: "border-success/60 text-success",
    alerta: "border-primary/60 text-primary-soft",
  }[tom];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${cor}`}
    >
      {children}
    </span>
  );
}
const tomStatus = (s: InscricaoStatus) =>
  s === "confirmada" ? "ok" : s === "cancelada" ? "neutro" : "alerta";

const BOTAO =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition";
const PRIMARIO = `${BOTAO} bg-primary-strong text-text-main hover:brightness-110 disabled:opacity-60`;
const SECUNDARIO = `${BOTAO} border border-border-strong text-text-main hover:bg-surface-raised disabled:opacity-60`;

function Dialogo({
  titulo,
  onClose,
  children,
}: {
  titulo: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={titulo}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-border bg-surface p-0 text-text-main backdrop:bg-secondary/75 backdrop:backdrop-blur-sm sm:m-auto sm:w-[min(680px,calc(100%-2rem))] sm:rounded-3xl"
    >
      <div className="flex flex-col gap-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-2xl leading-tight font-black uppercase italic">
            {titulo}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="grid size-11 shrink-0 place-items-center rounded-full text-text-muted transition hover:bg-surface-raised hover:text-text-main"
          >
            <X size={22} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

// ---- Formulários ----
const opcional = (v?: string) => (v?.trim() ? v.trim() : null);
const inteiro = (v?: string) => (v?.trim() ? Number(v) : null);
const decimal = (v?: string) => (v?.trim() ? v.trim().replace(",", ".") : null);

function camposCampeonato(c?: Campeonato): Field[] {
  return [
    { name: "nome", label: "Nome do campeonato", value: c?.nome, full: true },
    {
      name: "modalidade",
      label: "Modalidade",
      value: c?.modalidade ?? "jiu_jitsu",
      options: modalities,
      hint: c && c.total_categorias ? "Para trocar, remova as categorias antes." : undefined,
    },
    { name: "data_evento", label: "Data do evento", type: "date", value: c?.data_evento },
    { name: "localizacao", label: "Local", value: c?.localizacao, full: true },
    {
      name: "data_limite_inscricao",
      label: "Prazo de inscrição (opcional)",
      type: "date",
      value: c?.data_limite_inscricao ?? "",
      required: false,
      hint: "Sem prazo: inscrições até a véspera do evento.",
    },
    {
      name: "link_inscricao",
      label: "Link oficial de inscrição (opcional)",
      type: "url",
      value: c?.link_inscricao ?? "",
      required: false,
    },
    {
      name: "regras",
      label: "Regras e observações (opcional)",
      type: "textarea",
      value: c?.regras ?? "",
      required: false,
    },
  ];
}
const corpoCampeonato = (b: Record<string, string>) => ({
  nome: b.nome,
  modalidade: b.modalidade,
  data_evento: b.data_evento,
  localizacao: b.localizacao,
  data_limite_inscricao: opcional(b.data_limite_inscricao),
  link_inscricao: opcional(b.link_inscricao),
  regras: opcional(b.regras),
});

function camposCategoria(modalidade: string, k?: CategoriaCampeonato): Field[] {
  const requisito: Field =
    modalidade === "jiu_jitsu"
      ? {
          name: "faixa",
          label: "Faixa",
          value: k?.faixa ?? "",
          required: false,
          options: [
            { value: "", label: "Qualquer faixa" },
            ...FAIXAS_CATEGORIA.map((f) => ({ value: f, label: FAIXA_ROTULO[f] })),
          ],
        }
      : {
          name: "nivel",
          label: "Nível",
          value: k?.nivel ?? "",
          required: false,
          options: [
            { value: "", label: "Qualquer nível" },
            ...NIVEIS_TECNICOS.map((n) => ({ value: n, label: NIVEL_ROTULO[n] })),
          ],
        };
  const numero = (
    name: string,
    label: string,
    value: number | string | null | undefined,
    extra: Partial<Field> = {},
  ): Field => ({
    name,
    label,
    type: "number",
    value: value ?? "",
    required: false,
    ...extra,
  });
  return [
    {
      name: "nome",
      label: "Nome da categoria",
      value: k?.nome,
      full: true,
      hint: "Ex.: Adulto Masculino Azul Leve",
    },
    requisito,
    {
      name: "genero",
      label: "Gênero",
      value: k?.genero ?? "",
      required: false,
      options: [
        { value: "", label: "Aberta a todos" },
        { value: "masculino", label: "Masculino" },
        { value: "feminino", label: "Feminino" },
      ],
    },
    numero("idade_minima", "Idade mínima", k?.idade_minima, {
      min: 0,
      max: 120,
      hint: "Idade que o atleta completa no ano do evento.",
    }),
    numero("idade_maxima", "Idade máxima", k?.idade_maxima, { min: 0, max: 120 }),
    numero("peso_minimo", "Peso mínimo (kg)", k?.peso_minimo, { min: 10, max: 300, step: "0.01" }),
    numero("peso_maximo", "Peso máximo (kg)", k?.peso_maximo, {
      min: 10,
      max: 300,
      step: "0.01",
      hint: "Só informativo: a pesagem é no dia.",
    }),
    numero("vagas", "Vagas", k?.vagas, { min: 1, max: 10000, hint: "Em branco: sem limite." }),
  ];
}
const corpoCategoria = (modalidade: string, b: Record<string, string>) => ({
  nome: b.nome,
  faixa: modalidade === "jiu_jitsu" ? opcional(b.faixa) : null,
  nivel: modalidade === "jiu_jitsu" ? null : opcional(b.nivel),
  genero: opcional(b.genero),
  idade_minima: inteiro(b.idade_minima),
  idade_maxima: inteiro(b.idade_maxima),
  peso_minimo: decimal(b.peso_minimo),
  peso_maximo: decimal(b.peso_maximo),
  vagas: inteiro(b.vagas),
});

// ---- Tela ----
export function Campeonatos({ role }: { role: UserRole }) {
  return role === "aluno" ? (
    <CampeonatosAluno />
  ) : (
    <CampeonatosEquipe podeApagar={role === "admin"} />
  );
}

function Resumo({ c }: { c: Pick<Campeonato, "data_evento" | "localizacao" | "modalidade"> }) {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-muted">
      <span className="inline-flex items-center gap-1.5">
        <CalendarDays size={15} aria-hidden="true" />
        {day(c.data_evento)}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <MapPin size={15} aria-hidden="true" />
        {c.localizacao}
      </span>
      <span>{labels[c.modalidade]}</span>
    </p>
  );
}

function CampeonatosEquipe({ podeApagar }: { podeApagar: boolean }) {
  const [periodo, setPeriodo] = useState<"proximos" | "passados">("proximos");
  const [revisao, setRevisao] = useState(0);
  const [aberto, setAberto] = useState<string>();
  const [novo, setNovo] = useState(false);
  const r = useResource<Campeonato[]>(`/campeonatos?periodo=${periodo}`, revisao);
  if (aberto)
    return (
      <DetalheCampeonato
        id={aberto}
        podeApagar={podeApagar}
        onVoltar={() => {
          setAberto(undefined);
          setRevisao((v) => v + 1);
        }}
      />
    );
  return (
    <Card
      title="Campeonatos"
      action={
        <button type="button" className={PRIMARIO} onClick={() => setNovo(true)}>
          <Plus size={18} aria-hidden="true" /> Novo campeonato
        </button>
      }
    >
      <div
        role="tablist"
        aria-label="Período"
        className="mb-4 inline-flex rounded-full border border-border p-1"
      >
        {(["proximos", "passados"] as const).map((p) => (
          <button
            key={p}
            role="tab"
            type="button"
            aria-selected={periodo === p}
            onClick={() => setPeriodo(p)}
            className={`min-h-10 rounded-full px-4 text-sm font-bold transition ${
              periodo === p
                ? "bg-surface-raised text-text-main"
                : "text-text-muted hover:text-text-main"
            }`}
          >
            {p === "proximos" ? "Próximos" : "Passados"}
          </button>
        ))}
      </div>
      <Loading loading={r.loading && !r.data} error={r.error} />
      {r.data?.length === 0 && (
        <p className="py-8 text-center text-text-muted">
          {periodo === "proximos"
            ? "Nenhum campeonato agendado. Cadastre o primeiro em “Novo campeonato”."
            : "Nenhum campeonato passado."}
        </p>
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {r.data?.map((c) => (
          <li
            key={c.id}
            className="grid gap-2 rounded-2xl border border-border bg-surface-raised p-4"
          >
            <p className="flex items-start gap-2 font-semibold text-text-main">
              <Trophy size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-primary-soft" />
              {c.nome}
            </p>
            <Resumo c={c} />
            <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
              <Chip tom={c.inscricoes_abertas ? "ok" : "neutro"}>{prazoTexto(c)}</Chip>
              {c.total_categorias} categoria(s) · {c.total_inscritos} inscrito(s)
            </p>
            <button
              type="button"
              className={`${SECUNDARIO} justify-self-start`}
              onClick={() => setAberto(c.id)}
            >
              Abrir
            </button>
          </li>
        ))}
      </ul>
      {novo && (
        <Dialogo titulo="Novo campeonato" onClose={() => setNovo(false)}>
          <Form
            fields={camposCampeonato()}
            submit="Criar campeonato"
            onSubmit={async (b) => {
              const c = await api<CampeonatoDetalhe>("/campeonatos", {
                method: "POST",
                body: corpoCampeonato(b),
              });
              setNovo(false);
              setAberto(c.id);
            }}
          />
        </Dialogo>
      )}
    </Card>
  );
}

function DetalheCampeonato({
  id,
  podeApagar,
  onVoltar,
}: {
  id: string;
  podeApagar: boolean;
  onVoltar: () => void;
}) {
  const [revisao, setRevisao] = useState(0);
  const [editando, setEditando] = useState(false);
  const [categoria, setCategoria] = useState<CategoriaCampeonato | "nova">();
  const [falha, setFalha] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const r = useResource<CampeonatoDetalhe>(`/campeonatos/${id}`, revisao);
  const c = r.data;
  const recarregar = () => setRevisao((v) => v + 1);

  async function agir(fn: () => Promise<unknown>, depois = recarregar) {
    if (ocupado) return;
    setOcupado(true);
    setFalha("");
    try {
      await fn();
      depois();
    } catch (e) {
      setFalha(errorMessage(e));
    } finally {
      setOcupado(false);
    }
  }

  const voltar = (
    <button type="button" className={SECUNDARIO} onClick={onVoltar}>
      <ChevronLeft size={18} aria-hidden="true" /> Campeonatos
    </button>
  );
  if (!c)
    return (
      <Card title="Campeonato" action={voltar}>
        <Loading loading={r.loading} error={r.error} />
      </Card>
    );
  const inscricao = (i: CampeonatoDetalhe["inscricoes"][number], body: object) =>
    agir(() => api(`/campeonatos/inscricoes/${i.id}`, { method: "PATCH", body }));

  return (
    <>
      <Notice error={falha} />
      <Card title={c.nome} action={voltar}>
        <div className="grid gap-3">
          <Resumo c={c} />
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Chip tom={c.inscricoes_abertas ? "ok" : "neutro"}>{prazoTexto(c)}</Chip>
            {c.link_inscricao && (
              <a
                href={c.link_inscricao}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-primary-soft underline-offset-4 hover:underline"
              >
                Inscrição oficial <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </p>
          {c.regras && (
            <p className="text-sm whitespace-pre-line text-text-main [overflow-wrap:anywhere]">
              {c.regras}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SECUNDARIO} onClick={() => setEditando(true)}>
              <Pencil size={16} aria-hidden="true" /> Editar campeonato
            </button>
            {podeApagar && (
              <button
                type="button"
                className={SECUNDARIO}
                disabled={ocupado}
                onClick={() =>
                  confirm(`Apagar "${c.nome}"? As categorias vão junto.`) &&
                  void agir(() => api(`/campeonatos/${c.id}`, { method: "DELETE" }), onVoltar)
                }
              >
                <Trash2 size={16} aria-hidden="true" /> Apagar
              </button>
            )}
          </div>
        </div>
      </Card>

      <Card
        title="Categorias"
        action={
          <button type="button" className={PRIMARIO} onClick={() => setCategoria("nova")}>
            <Plus size={18} aria-hidden="true" /> Nova categoria
          </button>
        }
      >
        <Table
          headers={["Categoria", "Requisitos", "Peso", "Vagas", "Ação"]}
          empty={c.categorias.length === 0}
        >
          {c.categorias.map((k) => (
            <tr key={k.id}>
              <td className="font-semibold">{k.nome}</td>
              <td>
                {requisitoTexto(k)} · {generoTexto(k.genero)} · {idadeTexto(k)}
              </td>
              <td>{pesoTexto(k) ?? "—"}</td>
              <td>{vagasTexto(k)}</td>
              <td>
                <span className="flex flex-wrap gap-2">
                  <button type="button" className="secondary" onClick={() => setCategoria(k)}>
                    Editar
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={ocupado}
                    onClick={() =>
                      confirm(`Apagar a categoria "${k.nome}"?`) &&
                      void agir(() =>
                        api(`/campeonatos/${c.id}/categorias/${k.id}`, { method: "DELETE" }),
                      )
                    }
                  >
                    Apagar
                  </button>
                </span>
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title={`Inscritos (${c.total_inscritos})`}>
        <Table
          headers={["Aluno", "Categoria", "Situação", "Ação"]}
          empty={c.inscricoes.length === 0}
        >
          {c.inscricoes.map((i) => (
            <tr key={i.id} className={i.status === "cancelada" ? "opacity-60" : undefined}>
              <td>
                <span className="font-semibold">{i.aluno_nome}</span>
                <small className="block text-text-muted">{i.faixa}</small>
              </td>
              <td>{i.categoria_nome}</td>
              <td>
                <span className="flex flex-wrap gap-1.5">
                  <Chip tom={tomStatus(i.status)}>{STATUS_ROTULO[i.status]}</Chip>
                  {i.status !== "cancelada" && (
                    <Chip tom={i.pago ? "ok" : "neutro"}>{i.pago ? "Pago" : "Não pago"}</Chip>
                  )}
                </span>
              </td>
              <td>
                {i.status !== "cancelada" && (
                  <span className="flex flex-wrap gap-2">
                    {i.status === "pendente" && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={ocupado}
                        onClick={() => void inscricao(i, { status: "confirmada" })}
                      >
                        Confirmar
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary"
                      disabled={ocupado}
                      onClick={() => void inscricao(i, { pago: !i.pago })}
                    >
                      {i.pago ? "Desmarcar pago" : "Marcar pago"}
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={ocupado}
                      onClick={() =>
                        confirm(`Cancelar a inscrição de ${i.aluno_nome}?`) &&
                        void inscricao(i, { status: "cancelada" })
                      }
                    >
                      Cancelar
                    </button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      {editando && (
        <Dialogo titulo="Editar campeonato" onClose={() => setEditando(false)}>
          <Form
            fields={camposCampeonato(c)}
            onSubmit={async (b) => {
              const corpo = corpoCampeonato(b);
              // modalidade só vai se mudou: a API recusa trocar com categorias cadastradas
              const { modalidade, ...resto } = corpo;
              await api(`/campeonatos/${c.id}`, {
                method: "PATCH",
                body: modalidade === c.modalidade ? resto : corpo,
              });
              setEditando(false);
              recarregar();
            }}
          />
        </Dialogo>
      )}
      {categoria && (
        <Dialogo
          titulo={categoria === "nova" ? "Nova categoria" : "Editar categoria"}
          onClose={() => setCategoria(undefined)}
        >
          <Form
            fields={camposCategoria(c.modalidade, categoria === "nova" ? undefined : categoria)}
            submit={categoria === "nova" ? "Criar categoria" : "Salvar"}
            onSubmit={async (b) => {
              await api(
                categoria === "nova"
                  ? `/campeonatos/${c.id}/categorias`
                  : `/campeonatos/${c.id}/categorias/${categoria.id}`,
                {
                  method: categoria === "nova" ? "POST" : "PATCH",
                  body: corpoCategoria(c.modalidade, b),
                },
              );
              setCategoria(undefined);
              recarregar();
            }}
          />
        </Dialogo>
      )}
    </>
  );
}

function CampeonatosAluno() {
  const [revisao, setRevisao] = useState(0);
  const [falha, setFalha] = useState("");
  const [ocupado, setOcupado] = useState<string>();
  const r = useResource<CampeonatoAluno[]>("/campeonatos", revisao);

  async function agir(chave: string, fn: () => Promise<unknown>) {
    if (ocupado) return;
    setOcupado(chave);
    setFalha("");
    try {
      await fn();
      setRevisao((v) => v + 1);
    } catch (e) {
      setFalha(errorMessage(e));
    } finally {
      setOcupado(undefined);
    }
  }

  return (
    <Card title="Campeonatos">
      <p className="mb-4 text-sm text-text-muted">
        Aparecem aqui os próximos campeonatos com categorias para a sua faixa, idade e gênero. A
        idade conta como a que você completa no ano do evento.
      </p>
      <Notice error={falha} />
      <Loading loading={r.loading && !r.data} error={r.error} />
      {r.data?.length === 0 && (
        <p className="py-8 text-center text-text-muted">
          Nenhum campeonato aberto para o seu perfil agora. Fale com o professor se achar que
          deveria aparecer algum.
        </p>
      )}
      <div className="grid gap-4">
        {r.data?.map((c) => (
          <article
            key={c.id}
            className="grid gap-3 rounded-2xl border border-border bg-surface-raised p-4 sm:p-5"
          >
            <header className="grid gap-1.5">
              <h3 className="!mt-0 flex items-start gap-2 text-lg font-bold text-text-main">
                <Trophy
                  size={20}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-primary-soft"
                />
                {c.nome}
              </h3>
              <Resumo c={c} />
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <Chip tom={c.inscricoes_abertas ? "ok" : "neutro"}>{prazoTexto(c)}</Chip>
                {c.link_inscricao && (
                  <a
                    href={c.link_inscricao}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-primary-soft underline-offset-4 hover:underline"
                  >
                    Inscrição oficial <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </p>
            </header>
            {c.regras && (
              <details className="text-sm">
                <summary className="cursor-pointer font-semibold text-text-main">Regras</summary>
                <p className="mt-2 whitespace-pre-line text-text-muted [overflow-wrap:anywhere]">
                  {c.regras}
                </p>
              </details>
            )}
            <ul className="grid gap-2">
              {c.categorias.map((k) => {
                const minha = k.minha_inscricao;
                const lotada = k.vagas != null && k.inscritos >= k.vagas;
                return (
                  <li
                    key={k.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-text-main">{k.nome}</p>
                      <p className="text-xs text-text-muted">
                        {[
                          requisitoTexto(k),
                          idadeTexto(k),
                          pesoTexto(k),
                          k.vagas != null && vagasTexto(k),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {minha ? (
                      <span className="flex flex-wrap items-center gap-2">
                        <Chip tom={tomStatus(minha.status)}>
                          Inscrição {STATUS_ROTULO[minha.status].toLowerCase()}
                        </Chip>
                        {minha.pago && <Chip tom="ok">Pago</Chip>}
                        <button
                          type="button"
                          className={SECUNDARIO}
                          disabled={!!ocupado}
                          onClick={() =>
                            confirm(`Cancelar sua inscrição em "${k.nome}"?`) &&
                            void agir(minha.id, () =>
                              api(`/campeonatos/inscricoes/${minha.id}`, {
                                method: "PATCH",
                                body: { status: "cancelada" },
                              }),
                            )
                          }
                        >
                          Cancelar
                        </button>
                      </span>
                    ) : c.inscricoes_abertas ? (
                      <button
                        type="button"
                        className={PRIMARIO}
                        disabled={!!ocupado || lotada}
                        onClick={() =>
                          void agir(k.id, () =>
                            api("/campeonatos/inscricoes", {
                              method: "POST",
                              body: { categoria_id: k.id },
                            }),
                          )
                        }
                      >
                        {lotada
                          ? "Lotada"
                          : ocupado === k.id
                            ? "Inscrevendo…"
                            : "Quero me inscrever"}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </article>
        ))}
      </div>
    </Card>
  );
}
