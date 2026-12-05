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
import { useState, type CSSProperties, type ReactNode } from "react";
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

/**
 * Cor do halo da moldura no hover: a própria faixa (token --color-faixa-*).
 * Preta brilharia preto sobre preto, então vira branco; coral, vermelho.
 */
function brilhoDaFaixa(fundo: string | undefined) {
  if (!fundo) return "var(--color-accent)";
  const cor = /^bg-faixa-([a-z]+)$/.exec(fundo)?.[1];
  if (cor === "preta") return "var(--color-accent)";
  return cor ? `var(--color-faixa-${cor})` : "var(--color-faixa-vermelha)";
}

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
    <div className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-accent/6 bg-background/45 px-2 py-3 shadow-[inset_0_1px_0_color-mix(in_srgb,var(--color-accent)_5%,transparent)]">
      <span className="max-w-full truncate text-[10px] font-light tracking-[0.2em] text-text-muted uppercase">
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
    // Carta física: vidro (glass) + reflexo diagonal + sombra longa; no hover
    // sobe 2%, um brilho atravessa (shimmer) e a moldura acende na cor da faixa.
    <article
      style={{ "--faixa-brilho": brilhoDaFaixa(faixa?.fundo) } as CSSProperties}
      className="glass shimmer group @container relative isolate flex h-full min-w-0 flex-col items-center overflow-hidden rounded-xl px-5 pt-6 pb-5 text-center transition duration-300 ease-out hover:scale-[1.02] hover:border-t-accent/35"
    >
      {/* reflexo de "foil" no canto superior, como numa carta impressa */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--color-accent)_8%,transparent),transparent_42%)]"
      />
      {aluno.financeiro === "inadimplente" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-primary/45 ring-inset shadow-[inset_0_24px_48px_-36px_var(--color-primary)]"
        />
      )}
      <span className="absolute top-4 left-5 max-w-[60%] truncate text-[10px] font-light tracking-[0.22em] text-text-muted uppercase">
        {labels[p.modalidade]}
      </span>
      <span className="absolute top-3.5 right-4">
        <SinalFinanceiro situacao={aluno.financeiro} />
      </span>

      {/* Identidade: a moldura grossa é a cor da faixa (Jiu-Jitsu). */}
      <div
        className={`mt-5 rounded-full p-1.5 ring-1 ring-border-strong transition duration-300 ease-out group-hover:scale-[1.04] group-hover:ring-2 group-hover:ring-[var(--faixa-brilho)] group-hover:shadow-[0_0_36px_-4px_var(--faixa-brilho)] ${faixa?.fundo ?? "bg-surface-raised"}`}
        title={jj ? p.faixa : undefined}
      >
        <Avatar
          nome={aluno.nome}
          foto={p.foto_url}
          className="size-20 rounded-full border-4 border-surface bg-surface-raised font-display text-3xl @min-[13rem]:size-24 @min-[13rem]:text-4xl font-black text-text-main"
        />
      </div>

      <h3 className="mt-4 w-full truncate font-display text-2xl leading-none font-black tracking-tight uppercase">
        {aluno.nome}
      </h3>
      <p className="mt-1.5 w-full truncate text-xs font-light tracking-wide text-text-muted">
        {jj ? `Faixa ${p.faixa.replace(/^faixa\s+/i, "")}` : p.faixa}
        {aluno.status === "inativo" && " · Inativo"}
      </p>

      <div className="mt-5 grid w-full grid-cols-1 gap-2 @min-[12rem]:grid-cols-2">
        <Atributo rotulo="Presença">
          <strong className="font-display text-3xl leading-none font-black">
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

      {/* empurra a ação para o pé da carta: cartas da mesma linha alinham o botão */}
      <span aria-hidden="true" className="min-h-5 flex-1" />
      {erro && (
        <p role="alert" className="mb-3 w-full text-xs text-primary-soft">
          {erro}
        </p>
      )}
      {cobrar ? (
        <button
          type="button"
          onClick={cobrarNoWhatsApp}
          disabled={cobrando}
          className="btn-cta inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold tracking-wide whitespace-nowrap uppercase"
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
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-accent/20 bg-accent/3 px-4 text-sm font-extrabold tracking-wide whitespace-nowrap text-text-main uppercase transition duration-200 hover:border-accent/60 hover:bg-accent/8 focus-visible:outline-0 focus-visible:halo-focus"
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
    <ul className="stagger mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {alunos.map((a) => (
        <li key={a.id} className="min-w-0">
          <AlunoCard aluno={a} podeCobrar={podeCobrar} onFicha={() => onFicha(a.id)} />
        </li>
      ))}
    </ul>
  );
}
