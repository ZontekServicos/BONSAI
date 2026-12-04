/**
 * Galeria de alunos ("gestão de elenco"): um card por aluno com a foto
 * emoldurada pela cor da faixa, frequência dos últimos 30 dias, grau em
 * traços e um sinal financeiro só de cor (nunca valores ou datas).
 *
 * Ação do card:
 *   inadimplente + gestor → "Cobrar": POST /notificacoes/cobrar e abre o
 *     WhatsApp com a mensagem pronta (a API escolhe aluno ou responsável);
 *   demais casos (e sempre para o professor) → "Ver ficha".
 * O professor vê o badge, mas não cobra: cobranca_payment_id só vem para o gestor.
 */
import { useState, type ReactNode } from "react";
import { MessageCircle, IdCard } from "lucide-react";
import type { AlunoElenco, CobrancaWhatsApp, SituacaoElenco } from "../types/contract";
import { MODALIDADE_COM_FAIXA } from "../types/contract";
import { api, errorMessage } from "../lib/api";
import { Avatar } from "./Perfil";
import { desenhoFaixa, legendaGrau } from "./Faixa";
import { labels } from "./ui";

const SINAL: Record<SituacaoElenco, { cor: string; texto: string }> = {
  em_dia: { cor: "bg-accent", texto: "Mensalidade em dia" },
  vencendo: { cor: "bg-warning", texto: "Mensalidade vencendo em breve" },
  inadimplente: {
    cor: "bg-primary shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-primary)_25%,transparent)]",
    texto: "Inadimplente",
  },
};

/** Abre a aba ainda dentro do clique (evita bloqueio de pop-up), sem opener. */
const abrirAba = () => {
  const w = window.open("", "_blank");
  if (w) w.opener = null;
  return w;
};

function SinalFinanceiro({ situacao }: { situacao: SituacaoElenco }) {
  const s = SINAL[situacao];
  return (
    <span
      role="img"
      aria-label={s.texto}
      title={s.texto}
      className={`block size-5 shrink-0 rounded-full border-2 border-surface ring-1 ring-border-strong ${s.cor}`}
    />
  );
}

/** Grau em traços: preenchidos até o grau atual (mínimo de 4 posições). */
function TracosGrau({ graus }: { graus: number }) {
  const total = Math.max(4, Math.min(graus, 6));
  return (
    <span role="img" aria-label={legendaGrau(graus)} className="flex h-5 items-center gap-1">
      {Array.from({ length: total }, (_, i) => (
        <i
          key={i}
          className={`h-full w-1.5 rounded-sm ${i < graus ? "bg-text-main" : "bg-border-strong/50"}`}
        />
      ))}
    </span>
  );
}

function Atributo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5 rounded-xl bg-background/60 px-2 py-2.5">
      <span className="max-w-full truncate text-[10px] font-bold tracking-[0.12em] text-text-subtle uppercase">
        {rotulo}
      </span>
      {children}
    </div>
  );
}

export function AlunoCard({
  aluno,
  podeCobrar,
  onFicha,
}: {
  aluno: AlunoElenco;
  podeCobrar: boolean;
  onFicha: () => void;
}) {
  const [cobrando, setCobrando] = useState(false);
  const [erro, setErro] = useState("");
  const p = aluno.perfil;
  const jj = p.modalidade === MODALIDADE_COM_FAIXA;
  const faixa = jj ? desenhoFaixa(p.faixa) : null;
  const cobrar = podeCobrar && aluno.financeiro === "inadimplente" && aluno.cobranca_payment_id;

  async function cobrarNoWhatsApp() {
    if (!aluno.cobranca_payment_id || cobrando) return;
    setCobrando(true);
    setErro("");
    const aba = abrirAba();
    try {
      const c = await api<CobrancaWhatsApp>("/notificacoes/cobrar", {
        method: "POST",
        body: { payment_id: aluno.cobranca_payment_id },
      });
      if (aba) aba.location.href = c.whatsapp_url;
      else window.location.href = c.whatsapp_url;
    } catch (e) {
      aba?.close();
      setErro(errorMessage(e));
    } finally {
      setCobrando(false);
    }
  }

  return (
    <article
      className={`@container relative flex min-w-0 flex-col items-center rounded-xl border bg-surface px-4 pt-5 pb-4 text-center transition duration-200 hover:border-accent/20 ${
        aluno.financeiro === "inadimplente" ? "border-primary/40" : "border-border"
      }`}
    >
      <span className="absolute top-3.5 left-4 max-w-[60%] truncate text-[10px] font-bold tracking-[0.16em] text-text-subtle uppercase">
        {labels[p.modalidade]}
      </span>
      <span className="absolute top-3 right-3">
        <SinalFinanceiro situacao={aluno.financeiro} />
      </span>

      {/* Identidade: a moldura grossa é a cor da faixa (Jiu-Jitsu). */}
      <div
        className={`mt-4 rounded-full p-1.5 ring-1 ring-border-strong ${faixa?.fundo ?? "bg-surface-raised"}`}
        title={jj ? p.faixa : undefined}
      >
        <Avatar
          nome={aluno.nome}
          foto={p.foto_url}
          className="size-20 rounded-full border-4 border-surface bg-surface-raised font-display text-3xl @min-[13rem]:size-24 @min-[13rem]:text-4xl font-black text-text-main"
        />
      </div>

      <h3 className="mt-3 w-full truncate font-display text-xl leading-tight font-extrabold uppercase">
        {aluno.nome}
      </h3>
      <p className="mt-0.5 w-full truncate text-xs text-text-muted">
        {jj ? `Faixa ${p.faixa.replace(/^faixa\s+/i, "")}` : p.faixa}
        {aluno.status === "inativo" && " · Inativo"}
      </p>

      <div className="mt-4 grid w-full grid-cols-1 gap-2 @min-[12rem]:grid-cols-2">
        <Atributo rotulo="Presença">
          <strong className="font-display text-2xl leading-none font-extrabold">
            {aluno.frequencia_30d == null ? "—" : `${aluno.frequencia_30d}%`}
          </strong>
        </Atributo>
        <Atributo rotulo={jj ? "Grau" : "Nível"}>
          {jj ? (
            <TracosGrau graus={p.graduacao_nivel} />
          ) : (
            <strong className="max-w-full truncate text-sm font-bold">{p.faixa}</strong>
          )}
        </Atributo>
      </div>

      {erro && (
        <p role="alert" className="mt-3 w-full text-xs text-primary-soft">
          {erro}
        </p>
      )}
      {cobrar ? (
        <button
          type="button"
          onClick={cobrarNoWhatsApp}
          disabled={cobrando}
          className="btn-cta mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl whitespace-nowrap px-4 text-sm font-bold focus-visible:outline-primary"
        >
          <MessageCircle
            size={17}
            aria-hidden="true"
            className="hidden shrink-0 @min-[11rem]:block"
          />
          {cobrando ? "Abrindo…" : "Cobrar"}
        </button>
      ) : (
        <button
          type="button"
          onClick={onFicha}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl whitespace-nowrap border border-accent/25 px-4 text-sm font-bold text-text-main transition hover:border-accent/60 focus-visible:outline-primary"
        >
          <IdCard size={17} aria-hidden="true" className="hidden shrink-0 @min-[11rem]:block" />
          Ver ficha
        </button>
      )}
    </article>
  );
}

export function GaleriaAlunos({
  alunos,
  podeCobrar,
  onFicha,
}: {
  alunos: AlunoElenco[];
  podeCobrar: boolean;
  onFicha: (id: string) => void;
}) {
  if (!alunos.length) return <div className="empty">Nenhum aluno encontrado.</div>;
  return (
    <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {alunos.map((a) => (
        <li key={a.id} className="min-w-0">
          <AlunoCard aluno={a} podeCobrar={podeCobrar} onFicha={() => onFicha(a.id)} />
        </li>
      ))}
    </ul>
  );
}
