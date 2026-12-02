/**
 * Cores de faixa de Jiu-Jitsu a partir do texto livre de `aluno_profile.faixa`
 * ("Faixa azul", "Azul", "Cinza e branca", "Vermelha e preta"…). Fonte única
 * para o desenho da faixa (components/Faixa.tsx) e para a elegibilidade de
 * campeonatos (API), para que os dois nunca discordem.
 */

export const CORES_FAIXA = [
  "branca",
  "cinza",
  "amarela",
  "laranja",
  "verde",
  "azul",
  "roxa",
  "marrom",
  "preta",
  "vermelha",
] as const;
export type CorFaixa = (typeof CORES_FAIXA)[number];

/** Faixas aceitas numa categoria de campeonato (a coral vira categoria própria). */
export const FAIXAS_CATEGORIA = [
  "branca",
  "cinza",
  "amarela",
  "laranja",
  "verde",
  "azul",
  "roxa",
  "marrom",
  "preta",
  "coral",
  "vermelha",
] as const;
export type FaixaCategoria = (typeof FAIXAS_CATEGORIA)[number];

export const FAIXA_ROTULO: Record<FaixaCategoria, string> = {
  branca: "Branca",
  cinza: "Cinza",
  amarela: "Amarela",
  laranja: "Laranja",
  verde: "Verde",
  azul: "Azul",
  roxa: "Roxa",
  marrom: "Marrom",
  preta: "Preta",
  coral: "Coral",
  vermelha: "Vermelha",
};

// Radical (sem acento) → cor.
const RADICAIS: [string, CorFaixa][] = [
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

/** Cores citadas no texto, na ordem em que aparecem ("Cinza e branca" → [cinza, branca]). */
export function coresDaFaixa(texto: string): { cores: CorFaixa[]; coral: boolean } {
  const t = texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  const cores = RADICAIS.flatMap(([r, cor]) => {
    const i = t.indexOf(r);
    return i < 0 ? [] : [{ i, cor }];
  })
    .sort((a, b) => a.i - b.i)
    .map((a) => a.cor);
  const coral = t.includes("coral") || (cores[0] === "vermelha" && cores[1] === "preta");
  return { cores, coral };
}

/**
 * Faixa para comparar com a categoria: a cor principal ("Cinza e branca" →
 * cinza; "Vermelha e preta" → coral). Texto não reconhecido → null.
 */
export function faixaCategoria(texto: string | null | undefined): FaixaCategoria | null {
  if (!texto) return null;
  const { cores, coral } = coresDaFaixa(texto);
  if (coral) return "coral";
  return cores[0] ?? null;
}

/** Idade para categoria (regra IBJJF/CBJJ): a que o atleta completa no ano do evento. */
export const idadeNoAnoDoEvento = (dataNascimento: string, dataEvento: string) =>
  Number(dataEvento.slice(0, 4)) - Number(dataNascimento.slice(0, 4));
