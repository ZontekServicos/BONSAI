/**
 * Faixa de Jiu-Jitsu desenhada: barra na cor da graduação, ponteira (preta;
 * vermelha na faixa preta) com os graus em fita branca e, nas faixas infantis
 * de duas cores (ex.: "Cinza e branca"), a listra central.
 *
 * A cor vem do texto livre de `faixa` ("Faixa azul", "Azul", "Amarela e preta"…).
 * Texto não reconhecido ⇒ só a legenda, sem inventar cor.
 * Cores: tokens --color-faixa-* em index.css (adulto sóbrio, infantil saturado).
 */

type Cor =
  | "branca"
  | "cinza"
  | "amarela"
  | "laranja"
  | "verde"
  | "azul"
  | "roxa"
  | "marrom"
  | "preta"
  | "vermelha";

// Radical (sem acento) → cor. "coral" é tratada à parte (vermelha + preta).
const RADICAIS: [string, Cor][] = [
  ["branc", "branca"],
  ["cinz", "cinza"],
  ["amarel", "amarela"],
  ["laranj", "laranja"],
  ["verde", "verde"],
  ["azul", "azul"],
  ["rox", "roxa"],
  ["marrom", "marrom"],
  ["pret", "preta"],
  ["vermelh", "vermelha"],
];
const INFANTIS = new Set<Cor>(["cinza", "amarela", "laranja", "verde"]);
/** Mais que isso não cabe na ponteira; a legenda mostra o número real. */
const MAX_GRAUS_DESENHADOS = 6;

// Classes literais: o Tailwind 4 só emite a variável de tema que algum utilitário usa.
const FUNDO: Record<Cor, string> = {
  branca: "bg-faixa-branca",
  cinza: "bg-faixa-cinza",
  amarela: "bg-faixa-amarela",
  laranja: "bg-faixa-laranja",
  verde: "bg-faixa-verde",
  azul: "bg-faixa-azul",
  roxa: "bg-faixa-roxa",
  marrom: "bg-faixa-marrom",
  preta: "bg-faixa-preta",
  vermelha: "bg-faixa-vermelha",
};
const CORAL =
  "bg-[repeating-linear-gradient(90deg,var(--color-faixa-vermelha)_0_10%,var(--color-faixa-preta)_10%_20%)]";

export type DesenhoFaixa = {
  /** Classes de cor (utilitários do Tailwind). */
  fundo: string;
  /** Listra central das faixas infantis de duas cores. */
  listra?: string;
  /** Ausente na coral: os blocos vermelho/preto já são a faixa. */
  ponteira?: string;
  infantil: boolean;
};

export function desenhoFaixa(texto: string): DesenhoFaixa | null {
  const t = texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  const achadas = RADICAIS.flatMap(([r, cor]) => {
    const i = t.indexOf(r);
    return i < 0 ? [] : [{ i, cor }];
  })
    .sort((a, b) => a.i - b.i)
    .map((a) => a.cor);
  const coral = t.includes("coral") || (achadas[0] === "vermelha" && achadas[1] === "preta");
  if (coral)
    return {
      fundo: CORAL,
      infantil: false,
    };
  const [base, segunda] = achadas;
  if (!base) return null;
  return {
    fundo: FUNDO[base],
    listra:
      INFANTIS.has(base) && (segunda === "branca" || segunda === "preta")
        ? FUNDO[segunda]
        : undefined,
    // Faixa preta: ponteira vermelha (preta sobre preta some).
    ponteira: base === "preta" ? "bg-faixa-ponteira-preta" : "bg-faixa-ponteira",
    infantil: INFANTIS.has(base),
  };
}

export const legendaGrau = (n: number) => (n <= 0 ? "sem grau" : `${n}º grau`);

/** Só a barra (decorativa: o texto da graduação vai na legenda ao lado/abaixo). */
export function FaixaVisual({ faixa, graus }: { faixa: string; graus: number }) {
  const d = desenhoFaixa(faixa);
  if (!d) return null;
  const desenhados = Math.min(Math.max(graus, 0), MAX_GRAUS_DESENHADOS);
  return (
    <div
      aria-hidden="true"
      data-faixa={d.infantil ? "infantil" : "adulta"}
      className={`relative flex h-4 w-full max-w-[18rem] overflow-hidden rounded-[3px] shadow-[0_6px_16px_-8px_color-mix(in_srgb,var(--color-secondary)_90%,transparent),inset_0_-2px_0_color-mix(in_srgb,var(--color-secondary)_18%,transparent)] ring-1 ring-border-strong ${d.fundo}`}
    >
      {d.listra && (
        <span className={`absolute inset-x-0 top-1/2 h-[32%] -translate-y-1/2 ${d.listra}`} />
      )}
      {/* Ponteira um pouco antes da ponta, como na faixa real; graus da ponta para dentro. */}
      {d.ponteira && (
        <span
          className={`relative mr-[10%] ml-auto flex h-full w-[32%] min-w-14 items-stretch justify-end gap-[3px] px-[5px] ${d.ponteira}`}
        >
          {Array.from({ length: desenhados }, (_, i) => (
            <i key={i} className="w-[3px] bg-faixa-grau" />
          ))}
        </span>
      )}
    </div>
  );
}
