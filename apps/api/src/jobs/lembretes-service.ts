/**
 * Lembretes automáticos de mensalidade por WhatsApp ("Lembrete de Continuidade").
 *
 * Regras (ver também database/migrations/0011_lembretes_cobranca.sql):
 *   - Só mensalidades em aberto: sem entrada no caixa e status ≠ pago; aluno
 *     não inativo. Mesmo destinatário da cobrança manual (menor → responsável).
 *   - "vencimento": no dia do vencimento (até 2 dias depois, se o job falhou).
 *     "apos_3_dias": 3 dias depois, se ainda em aberto (até o 6º dia).
 *     No máximo um de cada tipo por mensalidade.
 *   - Filtro de empatia: um número nunca recebe lembrete em dias seguidos nem
 *     duas vezes no mesmo dia. Irmãos vão juntos numa mensagem só ao responsável.
 *     Se o número tiver os dois tipos pendentes, vai só o mais antigo; o outro
 *     fica para a próxima janela permitida.
 *   - No máximo uma vez: a reserva (status 'enviando') é gravada e commitada
 *     antes da chamada à API. Só 'falhou' volta a ser tentado (até 3 vezes).
 */
import type { Database } from "../db.js";
import { one } from "../db.js";
import type { Config } from "../config.js";
import {
  destinatarioCobranca,
  mensagemLembrete,
  type Destinatario,
  type TipoLembrete,
} from "../modules/notificacoes.js";

/** Envia um texto para um número (E.164 sem "+"). Lança erro se não enviou. */
export type EnviarWhatsApp = (numero: string, texto: string) => Promise<void>;

/** Evolution API v2: POST {url}/message/sendText/{instância}, header apikey. */
export function evolutionApi(config: Config): EnviarWhatsApp {
  const { EVOLUTION_API_URL: url, EVOLUTION_API_KEY: key, EVOLUTION_INSTANCE: inst } = config;
  if (!url || !key || !inst) throw new Error("Evolution API não configurada");
  return async (numero, texto) => {
    const res = await fetch(`${url}/message/sendText/${encodeURIComponent(inst)}`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: key },
      body: JSON.stringify({ number: numero, text: texto }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok)
      throw new Error(`Evolution API respondeu ${res.status}: ${(await res.text()).slice(0, 300)}`);
  };
}

type Candidata = {
  payment_id: string;
  tipo: TipoLembrete;
  valor: string;
  competencia: string;
  data_vencimento: string;
  aluno_nome: string;
  aluno_whatsapp: string | null;
  menor: boolean;
  responsavel_nome: string | null;
  responsavel_whatsapp: string | null;
};

type Mensagem = {
  destinatario: Destinatario;
  tipo: TipoLembrete;
  payment_ids: string[];
  texto: string;
};

export type ResumoLembretes = {
  hoje: string;
  simulacao: boolean;
  enviados: number;
  falharam: number;
  /** Números com lembrete pendente que receberam algo ontem/hoje (filtro de empatia). */
  adiados: number;
  /** Mensalidades sem nenhum WhatsApp válido para o lembrete. */
  sem_whatsapp: number;
  /** Só na simulação: as mensagens que seriam enviadas. */
  mensagens?: { para: string; tipo: TipoLembrete; texto: string }[];
};

const MAX_TENTATIVAS = 3;
/** Mascara o número nos logs: 5511912345678 → 55119****5678. */
export const mascarar = (n: string) => `${n.slice(0, 5)}****${n.slice(-4)}`;

export async function lembretes(
  db: Database,
  config: Config,
  opcoes: {
    enviar: EnviarWhatsApp;
    /** Data de referência (YYYY-MM-DD, fuso de São Paulo). Padrão: hoje. */
    hoje?: string;
    /** Monta as mensagens sem gravar nem enviar. */
    simular?: boolean;
    /** Pausa entre envios (evita rajada no número da academia). */
    pausaMs?: number;
  },
): Promise<ResumoLembretes> {
  const hoje: string = opcoes.hoje ?? (await one(db, "SELECT fn_hoje_sp()::text AS d")).d;
  const simulacao = Boolean(opcoes.simular);

  // ---- 1. Seleção + reserva numa transação curta (serializada por lock) ----
  const plano = await db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(72106403)");
    const { rows } = await tx.query<Candidata>(
      `SELECT * FROM (
         SELECT f.payment_id, f.valor, f.data_vencimento,
                to_char(f.data_vencimento, 'YYYY-MM') AS competencia,
                u.nome AS aluno_nome, p.whatsapp AS aluno_whatsapp,
                coalesce(p.data_nascimento > ($1::date - interval '18 years')::date, false) AS menor,
                r.nome AS responsavel_nome, r.whatsapp AS responsavel_whatsapp,
                CASE WHEN f.data_vencimento >= $1::date - 2 THEN 'vencimento'
                     ELSE 'apos_3_dias' END::lembrete_tipo AS tipo
           FROM financeiro f
           JOIN users u ON u.id = f.user_id AND u.role = 'aluno' AND u.status <> 'inativo'
           JOIN aluno_profile p ON p.user_id = f.user_id
           LEFT JOIN responsaveis r ON r.id = p.responsavel_id
          WHERE f.status <> 'pago'
            AND NOT EXISTS (SELECT 1 FROM cash_flow c WHERE c.payment_id = f.payment_id)
            AND f.data_vencimento BETWEEN $1::date - 6 AND $1::date
       ) m
       WHERE NOT EXISTS (
         SELECT 1 FROM lembretes_cobranca l
          WHERE l.payment_id = m.payment_id AND l.tipo = m.tipo
            AND (l.status <> 'falhou' OR l.tentativas >= ${MAX_TENTATIVAS}))
       ORDER BY m.data_vencimento, m.aluno_nome, m.payment_id`,
      [hoje],
    );

    // Agrupa por número de destino.
    let semWhatsapp = 0;
    const porNumero = new Map<string, { d: Destinatario; itens: Candidata[] }>();
    for (const c of rows) {
      const d = destinatarioCobranca(c);
      if (!d) {
        semWhatsapp++;
        continue;
      }
      const g = porNumero.get(d.whatsapp) ?? { d, itens: [] };
      g.itens.push(c);
      porNumero.set(d.whatsapp, g);
    }

    // Filtro de empatia: números que já receberam algo ontem ou hoje.
    const recentes = new Set(
      (
        await tx.query<{ destinatario: string }>(
          `SELECT DISTINCT destinatario FROM lembretes_cobranca
            WHERE destinatario = ANY($1::text[]) AND status <> 'falhou'
              AND dia_envio >= $2::date - 1`,
          [[...porNumero.keys()], hoje],
        )
      ).rows.map((r) => r.destinatario),
    );

    const mensagens: Mensagem[] = [];
    let adiados = 0;
    for (const [numero, { d, itens }] of porNumero) {
      if (recentes.has(numero)) {
        adiados++;
        continue;
      }
      // Os dois tipos pendentes ⇒ só o mais antigo agora (uma mensagem por dia).
      const tipo: TipoLembrete = itens.some((i) => i.tipo === "apos_3_dias")
        ? "apos_3_dias"
        : "vencimento";
      let escolhidas = itens.filter((i) => i.tipo === tipo);
      if (!simulacao) {
        const reservadas = new Set<string>();
        for (const i of escolhidas) {
          const r = await one(
            tx,
            `INSERT INTO lembretes_cobranca (payment_id, tipo, destinatario, dia_envio)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (payment_id, tipo) DO UPDATE
               SET status = 'enviando', erro = NULL, destinatario = EXCLUDED.destinatario,
                   dia_envio = EXCLUDED.dia_envio,
                   tentativas = lembretes_cobranca.tentativas + 1
             WHERE lembretes_cobranca.status = 'falhou'
               AND lembretes_cobranca.tentativas < ${MAX_TENTATIVAS}
             RETURNING payment_id`,
            [i.payment_id, tipo, numero, hoje],
          );
          if (r) reservadas.add(r.payment_id);
        }
        escolhidas = escolhidas.filter((i) => reservadas.has(i.payment_id));
        if (!escolhidas.length) continue;
      }
      mensagens.push({
        destinatario: d,
        tipo,
        payment_ids: escolhidas.map((i) => i.payment_id),
        texto: mensagemLembrete({
          tipo,
          destinatario: d,
          itens: escolhidas.map((i) => ({
            aluno: i.aluno_nome,
            competencia: i.competencia,
            valor: i.valor,
          })),
          pix: config.PIX_CHAVE,
        }),
      });
    }
    return { mensagens, adiados, semWhatsapp };
  });

  const resumo: ResumoLembretes = {
    hoje,
    simulacao,
    enviados: 0,
    falharam: 0,
    adiados: plano.adiados,
    sem_whatsapp: plano.semWhatsapp,
  };
  if (simulacao) {
    resumo.mensagens = plano.mensagens.map((m) => ({
      para: mascarar(m.destinatario.whatsapp),
      tipo: m.tipo,
      texto: m.texto,
    }));
    return resumo;
  }

  // ---- 2. Envio, fora de transação (rede lenta não segura conexão/lock) ----
  for (const [n, m] of plano.mensagens.entries()) {
    if (n > 0 && opcoes.pausaMs) await new Promise((r) => setTimeout(r, opcoes.pausaMs));
    try {
      await opcoes.enviar(m.destinatario.whatsapp, m.texto);
      await db.query(
        `UPDATE lembretes_cobranca SET status = 'enviado'
          WHERE payment_id = ANY($1::uuid[]) AND tipo = $2`,
        [m.payment_ids, m.tipo],
      );
      resumo.enviados++;
    } catch (e) {
      const erro = (e instanceof Error ? e.message : String(e)).slice(0, 500) || "erro";
      await db.query(
        `UPDATE lembretes_cobranca SET status = 'falhou', erro = $3
          WHERE payment_id = ANY($1::uuid[]) AND tipo = $2`,
        [m.payment_ids, m.tipo, erro],
      );
      resumo.falharam++;
    }
  }
  return resumo;
}
