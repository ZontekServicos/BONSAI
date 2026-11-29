/**
 * Card de Emergência (detalhe do aluno, gestor e professor): o que importa
 * numa crise, na ordem em que se usa:
 *   tipo sanguíneo → contato de emergência (ligar/WhatsApp) → saúde →
 *   dados para a ficha do hospital (nome, nascimento, CPF, endereço).
 *
 * Fonte: GET /alunos/:id/ficha (só staff ou o próprio aluno). Dado sensível
 * (LGPD art. 11): aparece só aqui, no detalhe, nunca em listas.
 */
import { useState, type ReactNode } from "react";
import { Check, Copy, MessageCircle, Phone, Siren, TriangleAlert } from "lucide-react";
import type { FichaAluno } from "../types/contract";
import { Loading, day, useResource } from "./ui";

const PARENTESCO: Record<string, string> = {
  pai: "pai",
  mae: "mãe",
  tutor: "tutor(a)",
  outro: "responsável",
};

/** 5511912345678 → "+55 (11) 91234-5678"; outros países: "+<dígitos>". */
export function telefoneTexto(n: string) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : `+${n}`;
}
const cpfTexto = (c: string) => c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
const cepTexto = (c: string) => c.replace(/^(\d{5})(\d{3})$/, "$1-$2");

const ROTULO = "text-[10px] font-extrabold tracking-[0.14em] text-text-muted uppercase";
const BOTAO =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition focus-visible:outline-primary";

function Telefone({ numero, whatsapp = true }: { numero: string; whatsapp?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={`tel:+${numero}`}
        className={`${BOTAO} bg-primary-strong text-text-main hover:brightness-110`}
        aria-label={`Ligar para ${telefoneTexto(numero)}`}
      >
        <Phone size={16} aria-hidden="true" />
        <span className="tabular-nums">{telefoneTexto(numero)}</span>
      </a>
      {whatsapp && (
        <a
          href={`https://wa.me/${numero}`}
          target="_blank"
          rel="noreferrer"
          className={`${BOTAO} border border-border-strong text-text-main hover:bg-surface-raised`}
          aria-label={`WhatsApp ${telefoneTexto(numero)}`}
        >
          <MessageCircle size={16} aria-hidden="true" />
          WhatsApp
        </a>
      )}
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2 rounded-xl border border-border bg-surface/70 p-4">
      {/* !mt-0: anula o margin-top legado de .workspace-body h3 (fora de camada) */}
      <h3 className={`${ROTULO} !mt-0`}>{titulo}</h3>
      {children}
    </div>
  );
}

const Vazio = ({ children = "Não informado" }: { children?: ReactNode }) => (
  <p className="text-sm text-text-muted italic">{children}</p>
);

export function EmergencyView({ id }: { id: string }) {
  const r = useResource<FichaAluno>(`/alunos/${id}/ficha`);
  const [copiado, setCopiado] = useState(false);
  const a = r.data;
  const f = a?.ficha;
  const s = f?.saude;
  const e = f?.contato_emergencia;
  const resp = f?.responsavel;

  const endereco = f
    ? [f.endereco, f.bairro, f.cidade, f.cep && `CEP ${cepTexto(f.cep)}`].filter(Boolean).join(", ")
    : "";
  async function copiarFicha() {
    if (!a || !f) return;
    const linhas = [
      `Nome: ${a.nome}`,
      f.data_nascimento &&
        `Nascimento: ${day(f.data_nascimento)}${f.idade != null ? ` (${f.idade} anos)` : ""}`,
      f.cpf && `CPF: ${cpfTexto(f.cpf)}`,
      f.rg && `RG: ${f.rg}`,
      endereco && `Endereço: ${endereco}`,
      s?.tipo_sanguineo && `Tipo sanguíneo: ${s.tipo_sanguineo}`,
      e && `Contato de emergência: ${e.nome} (${e.parentesco}) ${telefoneTexto(e.telefone)}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(linhas.join("\n"));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // sem permissão de área de transferência: os dados seguem visíveis no card
    }
  }

  return (
    <section
      aria-labelledby="emergencia-titulo"
      className="card workspace-card border-l-4 border-l-primary bg-[linear-gradient(135deg,color-mix(in_srgb,var(--color-primary)_7%,transparent),transparent_55%)]"
    >
      <div className="card-head">
        <h2 id="emergencia-titulo" className="flex items-center gap-2">
          <Siren size={18} aria-hidden="true" className="text-primary-soft" />
          Emergência
        </h2>
        <span className="text-xs text-text-muted">Acesso rápido</span>
      </div>
      <div className="workspace-body grid gap-4">
        <Loading {...r} />
        {a && f && (
          <>
            {f.ficha_pendente && !e && (
              <p className="flex items-start gap-2 rounded-xl border border-primary/50 bg-primary-strong/10 p-3 text-sm text-text-main">
                <TriangleAlert
                  size={18}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-primary-soft"
                />
                Ficha antiga sem contato de emergência. Complete o cadastro deste aluno.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
              {/* 1. Tipo sanguíneo — o dado mais rápido de ler */}
              <div className="grid place-items-center content-center gap-1 rounded-xl border border-primary/40 bg-primary-strong/10 p-4 text-center">
                <span className={ROTULO}>Tipo sanguíneo</span>
                {s?.tipo_sanguineo ? (
                  <strong className="font-display text-5xl leading-none font-extrabold text-text-main">
                    {s.tipo_sanguineo}
                  </strong>
                ) : (
                  <Vazio />
                )}
              </div>
              {/* 2. Contato de emergência */}
              <Bloco titulo="Contato de emergência">
                {e ? (
                  <>
                    <p className="text-base font-semibold text-text-main">
                      {e.nome} <span className="font-normal text-text-muted">· {e.parentesco}</span>
                    </p>
                    <Telefone numero={e.telefone} />
                    {e.telefone2 && (
                      <div className="grid gap-1">
                        <span className="text-xs text-text-muted">Telefone alternativo</span>
                        <Telefone numero={e.telefone2} whatsapp={false} />
                      </div>
                    )}
                  </>
                ) : (
                  <Vazio />
                )}
                {f.menor_de_idade && resp && (
                  <div className="mt-2 grid gap-2 border-t border-border pt-3">
                    <p className="text-sm text-text-main">
                      <span className="font-semibold">{resp.nome}</span>{" "}
                      <span className="text-text-muted">
                        · responsável legal ({PARENTESCO[resp.parentesco] ?? resp.parentesco})
                      </span>
                    </p>
                    <Telefone numero={resp.whatsapp} />
                    {resp.telefone_emergencia !== resp.whatsapp && (
                      <Telefone numero={resp.telefone_emergencia} whatsapp={false} />
                    )}
                  </div>
                )}
              </Bloco>
            </div>
            {/* 3. Saúde: o que perguntar/avisar ao socorrista */}
            <Bloco titulo="Saúde">
              <dl className="grid gap-3 sm:grid-cols-3">
                {(
                  [
                    ["Condições médicas e alergias", s?.condicoes_medicas],
                    ["Lesões", s?.lesoes_cronicas],
                    ["Medicação contínua", s?.medicacao_continua],
                  ] as const
                ).map(([rotulo, valor]) => (
                  <div key={rotulo} className="min-w-0">
                    <dt className="text-xs text-text-muted">{rotulo}</dt>
                    <dd
                      className={`mt-0.5 text-sm whitespace-pre-line [overflow-wrap:anywhere] ${valor ? "font-semibold text-text-main" : "text-text-muted italic"}`}
                    >
                      {valor || "Nenhuma informada"}
                    </dd>
                  </div>
                ))}
              </dl>
            </Bloco>
            {/* 4. Ficha de entrada no hospital */}
            <Bloco titulo="Para a ficha do hospital">
              <dl className="grid gap-x-6 gap-y-0.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-y-3 [&>dt:not(:first-child)]:mt-2.5 sm:[&>dt:not(:first-child)]:mt-0">
                <dt className="text-text-muted">Nome</dt>
                <dd className="font-semibold text-text-main">{a.nome}</dd>
                <dt className="text-text-muted">Nascimento</dt>
                <dd className="text-text-main tabular-nums">
                  {f.data_nascimento
                    ? `${day(f.data_nascimento)}${f.idade != null ? ` · ${f.idade} anos` : ""}`
                    : "Não informado"}
                </dd>
                <dt className="text-text-muted">CPF</dt>
                <dd className="font-mono text-text-main">
                  {f.cpf ? cpfTexto(f.cpf) : "Não informado"}
                </dd>
                <dt className="text-text-muted">Endereço</dt>
                <dd className="text-text-main [overflow-wrap:anywhere]">
                  {endereco || "Não informado"}
                </dd>
              </dl>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-text-muted">
                  Dados sensíveis (LGPD): use só para o atendimento.
                </p>
                <button
                  type="button"
                  onClick={copiarFicha}
                  className={`${BOTAO} min-h-10 border border-border-strong text-text-main hover:bg-surface-raised`}
                >
                  {copiado ? (
                    <Check size={16} aria-hidden="true" className="text-success" />
                  ) : (
                    <Copy size={16} aria-hidden="true" />
                  )}
                  {copiado ? "Copiado" : "Copiar dados"}
                </button>
              </div>
              <span role="status" className="sr-only">
                {copiado ? "Dados copiados para a área de transferência" : ""}
              </span>
            </Bloco>
          </>
        )}
      </div>
    </section>
  );
}
