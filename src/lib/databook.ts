/**
 * Regras do Databook compartilhadas por API e front (sem Zod e sem DOM).
 *
 * Graduação = chave do currículo: a cor normalizada da faixa no Jiu-Jitsu
 * ("Faixa azul" → azul; "Cinza e branca" → cinza; coral → coral) ou o nível
 * técnico nas demais modalidades. O currículo de uma graduação é o que o aluno
 * precisa dominar enquanto está nela; as proibidas valem para quem está nela.
 */
import { FAIXAS_CATEGORIA, FAIXA_ROTULO, faixaCategoria } from "./faixas";
import {
  MODALIDADE_COM_FAIXA,
  NIVEIS_TECNICOS,
  NIVEL_ROTULO,
  type Modalidade,
  type NivelTecnico,
} from "../types/contract";

/** Graduações possíveis de uma modalidade, na ordem de progressão. */
export function graduacoesDa(modalidade: Modalidade): readonly string[] {
  return modalidade === MODALIDADE_COM_FAIXA ? FAIXAS_CATEGORIA : NIVEIS_TECNICOS;
}

export function rotuloGraduacao(modalidade: Modalidade, graduacao: string): string {
  if (modalidade === MODALIDADE_COM_FAIXA)
    return `Faixa ${(FAIXA_ROTULO as Record<string, string>)[graduacao]?.toLowerCase() ?? graduacao}`;
  return NIVEL_ROTULO[graduacao as NivelTecnico] ?? graduacao;
}

/** Graduação atual do aluno (null: faixa em texto livre não reconhecida). */
export function graduacaoDoAluno(p: {
  modalidade: Modalidade;
  faixa: string;
  nivel: NivelTecnico | null;
}): string | null {
  return p.modalidade === MODALIDADE_COM_FAIXA ? faixaCategoria(p.faixa) : p.nivel;
}

export const STATUS_PROGRESSO = ["estudando", "dominado", "validado"] as const;
export type StatusProgresso = (typeof STATUS_PROGRESSO)[number];
export const STATUS_PROGRESSO_ROTULO: Record<StatusProgresso, string> = {
  estudando: "Estudando",
  dominado: "Aguardando validação",
  validado: "Validada",
};

export const REQUISITO_TIPOS = ["obrigatoria", "recomendada", "proibida"] as const;
export type RequisitoTipo = (typeof REQUISITO_TIPOS)[number];
export const REQUISITO_ROTULO: Record<RequisitoTipo, string> = {
  obrigatoria: "Obrigatória",
  recomendada: "Recomendada",
  proibida: "Proibida",
};

/** Categorias sugeridas no cadastro de técnicas (o campo aceita outras). */
export const CATEGORIAS_SUGERIDAS = [
  "Fundamentos",
  "Quedas",
  "Guarda",
  "Raspagens",
  "Passagens",
  "Controle",
  "Finalizações",
  "Fugas e defesas",
  "Estratégia e didática",
] as const;

/** Escala de esforço percebido (Borg CR-10) usada no registro de treinos. */
export const RPE_ROTULO: Record<number, string> = {
  1: "Muito leve",
  2: "Leve",
  3: "Moderado",
  4: "Um pouco forte",
  5: "Forte",
  6: "Forte",
  7: "Muito forte",
  8: "Muito forte",
  9: "Quase máximo",
  10: "Máximo",
};

/** Quanto tempo atrás um treino ainda pode ser registrado. */
export const TREINO_DIAS_RETROATIVOS = 60;

export const META_STATUS = ["ativa", "concluida", "arquivada"] as const;
export type MetaStatus = (typeof META_STATUS)[number];

/** Vídeos: formatos que os navegadores tocam e o celular grava. */
export const VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime"] as const;
export type VideoMime = (typeof VIDEO_MIMES)[number];
export const VIDEO_EXTENSAO: Record<VideoMime, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};
/** Vídeo curto de execução/demonstração: 100 MB cobrem ~1–2 min em 1080p. */
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024;
/** Vídeos prontos por aluno (os antigos podem ser apagados para abrir espaço). */
export const VIDEOS_POR_ALUNO = 30;

/** Tipo do arquivo, com reserva pela extensão (alguns Androids mandam ""). */
export function mimeDoVideo(arquivo: { type: string; name: string }): VideoMime | null {
  const t = arquivo.type.toLowerCase();
  if ((VIDEO_MIMES as readonly string[]).includes(t)) return t as VideoMime;
  const ext = arquivo.name.toLowerCase().split(".").pop();
  if (ext === "mp4" || ext === "m4v") return "video/mp4";
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return "video/quicktime";
  return null;
}
