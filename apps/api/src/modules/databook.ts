/**
 * Databook do aluno (0013): currículo de técnicas, checklist com validação do
 * professor, técnicas proibidas, registro de treinos, metas e vídeos.
 *
 * Quem faz o quê:
 *   aluno (só o próprio)  marca "estudei hoje" / "já domino", registra treinos,
 *                         cria e atualiza metas, envia vídeos das execuções
 *   equipe (STAFF)        lê o Databook de qualquer aluno, valida ou devolve
 *                         técnicas (fila /databook/validacoes), cria metas,
 *                         comenta vídeos e envia demonstrações da academia
 *   gestor (admin)        edita o currículo e liga a trava de graduação
 *
 *   GET    /databook/config                         · PATCH (admin)
 *   GET    /databook/tecnicas                       (STAFF)  · POST/PATCH (admin)
 *   GET    /databook/validacoes                     (STAFF)
 *   GET    /databook/alunos/:id                     (STAFF ou o próprio aluno)
 *   POST   /databook/alunos/:id/tecnicas/:t/estudo  (aluno)
 *   PUT    /databook/alunos/:id/tecnicas/:t         (aluno) {status}
 *   POST   /databook/alunos/:id/tecnicas/:t/validacao | /devolucao (STAFF)
 *   GET|POST /databook/alunos/:id/treinos  · DELETE …/treinos/:treino
 *   GET|POST /databook/alunos/:id/metas    · PATCH …/metas/:meta · POST …/registros
 *   GET    /databook/alunos/:id/midias     · GET /databook/midias (demonstrações)
 *   POST   /databook/midias · POST …/:id/confirmar · PATCH …/:id/feedback · DELETE
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { one, type DB } from "../db.js";
import {
  route,
  text,
  uuid,
  date,
  page,
  paginate,
  found,
  fail,
  staffOrSelf,
  STAFF,
  modality,
  type Context,
} from "../http.js";
import { criarArmazenamento } from "../storage.js";
import {
  graduacaoDoAluno,
  graduacoesDa,
  REQUISITO_TIPOS,
  TREINO_DIAS_RETROATIVOS,
  VIDEO_EXTENSAO,
  VIDEO_MAX_BYTES,
  VIDEO_MIMES,
  VIDEOS_POR_ALUNO,
} from "../../../../src/lib/databook.js";
import type { Modalidade, NivelTecnico } from "../../../../src/types/contract.js";

/** Metas ativas por aluno: acima disso a lista vira lixo, não acompanhamento. */
const METAS_ATIVAS_MAX = 20;
const REGISTROS_POR_META = 12;

type PerfilDatabook = {
  id: string;
  nome: string;
  status: string;
  foto_url: string | null;
  modalidade: Modalidade;
  faixa: string;
  graduacao_nivel: number;
  nivel: NivelTecnico | null;
};

async function perfil(db: DB, id: string): Promise<PerfilDatabook> {
  return found(
    await one<PerfilDatabook>(
      db,
      `SELECT u.id, u.nome, u.status, p.foto_url, p.modalidade, p.faixa, p.graduacao_nivel, p.nivel
         FROM users u JOIN aluno_profile p ON p.user_id = u.id
        WHERE u.id = $1 AND u.role = 'aluno'`,
      [id],
    ),
  );
}

/** Só o próprio aluno: o checklist e o diário são a palavra DELE. */
function somenteOAluno(r: FastifyRequest, id: string) {
  if (r.account.role !== "aluno" || r.account.id !== id)
    fail(403, "SEM_PERMISSAO", "Só o próprio aluno registra isto.");
}

export async function travaLigada(db: DB): Promise<boolean> {
  const c = await one(db, "SELECT trava_graduacao FROM databook_config");
  return Boolean(c?.trava_graduacao);
}

/**
 * Técnicas obrigatórias da graduação que o aluno ainda não tem validadas
 * (nomes, em ordem). Vazio = apto a trocar de faixa/nível.
 */
export async function pendenciasDaGraduacao(
  db: DB,
  alunoId: string,
  modalidade: Modalidade,
  graduacao: string | null,
): Promise<string[]> {
  if (!graduacao) return [];
  const { rows } = await db.query(
    `SELECT t.nome
       FROM requisitos_graduacao rg
       JOIN tecnicas t ON t.id = rg.tecnica_id
       LEFT JOIN progresso_tecnica pt ON pt.tecnica_id = t.id AND pt.user_id = $1
      WHERE t.modalidade = $2 AND t.ativa AND rg.graduacao = $3 AND rg.tipo = 'obrigatoria'
        AND pt.status IS DISTINCT FROM 'validado'
      ORDER BY t.categoria, t.nome`,
    [alunoId, modalidade, graduacao],
  );
  return rows.map((x) => x.nome as string);
}

/** Técnica ativa da modalidade do aluno, e não proibida na graduação dele. */
async function tecnicaDoAluno(db: DB, a: PerfilDatabook, tecnicaId: string) {
  const t = found(
    await one(
      db,
      `SELECT t.id, t.nome,
              EXISTS (SELECT 1 FROM requisitos_graduacao rg
                       WHERE rg.tecnica_id = t.id AND rg.graduacao = $3 AND rg.tipo = 'proibida') AS proibida
         FROM tecnicas t WHERE t.id = $1 AND t.modalidade = $2 AND t.ativa`,
      [tecnicaId, a.modalidade, graduacaoDoAluno(a)],
    ),
  );
  if (t.proibida)
    fail(409, "TECNICA_PROIBIDA", `${t.nome} é proibida na sua graduação: não entra no checklist.`);
  return t as { id: string; nome: string };
}

/**
 * "Estudei": cria o progresso (estudando) ou soma um dia de estudo. Só conta
 * um dia novo quando a data é posterior ao último estudo (registrar duas vezes
 * no mesmo dia, ou um treino antigo, não infla a contagem).
 */
async function registrarEstudo(db: DB, alunoId: string, tecnicas: string[], dia: string) {
  if (!tecnicas.length) return;
  await db.query(
    `INSERT INTO progresso_tecnica (user_id, tecnica_id, status, vezes_estudada, ultimo_estudo)
     SELECT $1, t, 'estudando', 1, $3::date FROM unnest($2::uuid[]) AS t
     ON CONFLICT (user_id, tecnica_id) DO UPDATE SET
       vezes_estudada = progresso_tecnica.vezes_estudada
         + CASE WHEN progresso_tecnica.ultimo_estudo IS NULL
                  OR progresso_tecnica.ultimo_estudo < EXCLUDED.ultimo_estudo THEN 1 ELSE 0 END,
       ultimo_estudo = GREATEST(progresso_tecnica.ultimo_estudo, EXCLUDED.ultimo_estudo),
       updated_at = now()`,
    [alunoId, tecnicas, dia],
  );
}

const progressoSQL = `SELECT pt.status, pt.vezes_estudada, pt.ultimo_estudo, pt.dominado_em, pt.validado_em,
       v.nome AS validado_por_nome, pt.observacao_professor
  FROM progresso_tecnica pt LEFT JOIN users v ON v.id = pt.validado_por
 WHERE pt.user_id = $1 AND pt.tecnica_id = $2`;

const metaSQL = `SELECT m.id, m.titulo, m.descricao, m.prazo, m.status, m.progresso, m.created_at, m.concluida_em,
       CASE WHEN t.id IS NULL THEN NULL ELSE json_build_object('id', t.id, 'nome', t.nome) END AS tecnica,
       c.nome AS criada_por_nome,
       coalesce((SELECT json_agg(json_build_object('id', r.id, 'progresso', r.progresso, 'nota', r.nota,
                                                   'registrado_por_nome', ru.nome, 'created_at', r.created_at)
                                 ORDER BY r.created_at DESC)
                   FROM (SELECT * FROM meta_registros WHERE meta_id = m.id
                          ORDER BY created_at DESC LIMIT ${REGISTROS_POR_META}) r
                   LEFT JOIN users ru ON ru.id = r.registrado_por), '[]'::json) AS registros
  FROM metas m
  LEFT JOIN tecnicas t ON t.id = m.tecnica_id
  LEFT JOIN users c ON c.id = m.criada_por`;

const midiaSQL = `SELECT md.id, md.aluno_id, md.titulo, md.mime, md.tamanho::int AS tamanho, md.chave,
       md.feedback, md.feedback_em, md.created_at,
       CASE WHEN t.id IS NULL THEN NULL ELSE json_build_object('id', t.id, 'nome', t.nome) END AS tecnica,
       e.nome AS enviado_por_nome, f.nome AS feedback_por_nome
  FROM midias md
  LEFT JOIN tecnicas t ON t.id = md.tecnica_id
  LEFT JOIN users e ON e.id = md.enviado_por
  LEFT JOIN users f ON f.id = md.feedback_por`;

const requisitosSchema = z
  .array(z.strictObject({ graduacao: z.string().max(20), tipo: z.enum(REQUISITO_TIPOS) }))
  .max(20)
  .refine(
    (l) => new Set(l.map((x) => x.graduacao)).size === l.length,
    "Cada graduação aparece uma vez só nos requisitos.",
  );

function validarRequisitos(modalidade: Modalidade, requisitos: { graduacao: string }[]) {
  const validas = graduacoesDa(modalidade);
  const invalidas = requisitos.filter((x) => !validas.includes(x.graduacao));
  if (invalidas.length)
    fail(
      400,
      "VALIDATION_ERROR",
      `Graduação inválida para a modalidade: ${invalidas.map((x) => x.graduacao).join(", ")}.`,
    );
}

export function databookRoutes(app: FastifyInstance, ctx: Context) {
  const { db } = ctx;
  const armazenamento = criarArmazenamento(ctx.config);
  const aluno = z.strictObject({ id: uuid });
  const alunoTecnica = z.strictObject({ id: uuid, tecnica_id: uuid });
  const comUrl = (m: Record<string, unknown>) => {
    const { chave, ...resto } = m;
    return { ...resto, url: armazenamento!.urlLeitura(String(chave)) };
  };

  // ---------------------------------------------------------------- config
  route(app, ctx, "GET", "/databook/config", {}, async () => ({
    trava_graduacao: await travaLigada(db),
    videos_disponiveis: Boolean(armazenamento),
  }));
  route(
    app,
    ctx,
    "PATCH",
    "/databook/config",
    { role: "admin", body: z.strictObject({ trava_graduacao: z.boolean() }) },
    async (_r, _s, b) => {
      await db.query("UPDATE databook_config SET trava_graduacao = $1", [b.trava_graduacao]);
      return { trava_graduacao: b.trava_graduacao, videos_disponiveis: Boolean(armazenamento) };
    },
  );

  // -------------------------------------------------------------- currículo
  const tecnicaSQL = `SELECT t.id, t.modalidade, t.nome, t.categoria, t.descricao, t.ativa,
       coalesce((SELECT json_agg(json_build_object('graduacao', rg.graduacao, 'tipo', rg.tipo)
                                 ORDER BY rg.graduacao)
                   FROM requisitos_graduacao rg WHERE rg.tecnica_id = t.id), '[]'::json) AS requisitos,
       (SELECT count(*)::int FROM midias m
         WHERE m.tecnica_id = t.id AND m.aluno_id IS NULL AND m.status = 'pronta') AS videos
  FROM tecnicas t`;
  const tecnica = async (tx: DB, id: string) =>
    found(await one(tx, `${tecnicaSQL} WHERE t.id = $1`, [id]));

  route(
    app,
    ctx,
    "GET",
    "/databook/tecnicas",
    {
      role: STAFF,
      query: z.strictObject({
        modalidade: modality.optional(),
        inativas: z.literal("1").optional(),
      }),
    },
    async (_r, _s, _b, q) =>
      (
        await db.query(
          `${tecnicaSQL}
            WHERE ($1::modalidade IS NULL OR t.modalidade = $1) AND ($2 OR t.ativa)
            ORDER BY t.modalidade, t.categoria, t.nome`,
          [q.modalidade ?? null, q.inativas === "1"],
        )
      ).rows,
  );

  const camposTecnica = {
    nome: text(80).min(2),
    categoria: text(40).min(2),
    descricao: text(2000).nullable().optional(),
  };
  async function gravarRequisitos(
    tx: DB,
    id: string,
    requisitos: { graduacao: string; tipo: string }[],
  ) {
    await tx.query("DELETE FROM requisitos_graduacao WHERE tecnica_id = $1", [id]);
    if (requisitos.length)
      await tx.query(
        `INSERT INTO requisitos_graduacao (tecnica_id, graduacao, tipo)
         SELECT $1, g, t::requisito_tipo FROM unnest($2::text[], $3::text[]) AS x(g, t)`,
        [id, requisitos.map((x) => x.graduacao), requisitos.map((x) => x.tipo)],
      );
  }

  route(
    app,
    ctx,
    "POST",
    "/databook/tecnicas",
    {
      role: "admin",
      body: z.strictObject({
        modalidade: modality,
        ...camposTecnica,
        requisitos: requisitosSchema.default([]),
      }),
    },
    async (_r, reply, b) => {
      validarRequisitos(b.modalidade, b.requisitos);
      const criada = await db.transaction(async (tx) => {
        const { id } = await one(
          tx,
          `INSERT INTO tecnicas (modalidade, nome, categoria, descricao)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [b.modalidade, b.nome, b.categoria, b.descricao ?? null],
        );
        await gravarRequisitos(tx, id, b.requisitos);
        return tecnica(tx, id);
      });
      return reply.code(201).send(criada);
    },
  );

  route(
    app,
    ctx,
    "PATCH",
    "/databook/tecnicas/:id",
    {
      role: "admin",
      params: aluno,
      body: z
        .strictObject({
          nome: camposTecnica.nome.optional(),
          categoria: camposTecnica.categoria.optional(),
          descricao: camposTecnica.descricao,
          ativa: z.boolean().optional(),
          requisitos: requisitosSchema.optional(),
        })
        .refine((b) => Object.keys(b).length > 0, "Nada para alterar."),
    },
    async (_r, _s, b, _q, p) =>
      db.transaction(async (tx) => {
        const atual = found(
          await one(tx, "SELECT modalidade FROM tecnicas WHERE id = $1 FOR UPDATE", [p.id]),
        );
        if (b.requisitos) validarRequisitos(atual.modalidade, b.requisitos);
        await tx.query(
          `UPDATE tecnicas SET
             nome = coalesce($2, nome),
             categoria = coalesce($3, categoria),
             descricao = CASE WHEN $4::boolean THEN $5::text ELSE descricao END,
             ativa = coalesce($6::boolean, ativa),
             updated_at = now()
           WHERE id = $1`,
          [
            p.id,
            b.nome ?? null,
            b.categoria ?? null,
            b.descricao !== undefined,
            b.descricao ?? null,
            b.ativa ?? null,
          ],
        );
        if (b.requisitos) await gravarRequisitos(tx, p.id, b.requisitos);
        return tecnica(tx, p.id);
      }),
  );

  // ------------------------------------------------- fila de validação
  route(
    app,
    ctx,
    "GET",
    "/databook/validacoes",
    { role: STAFF },
    async () =>
      (
        await db.query(
          `SELECT u.id AS aluno_id, u.nome AS aluno_nome, ap.foto_url, ap.faixa,
                t.id AS tecnica_id, t.nome AS tecnica_nome, t.categoria,
                pt.dominado_em, pt.vezes_estudada
           FROM progresso_tecnica pt
           JOIN users u ON u.id = pt.user_id AND u.status <> 'inativo'
           JOIN aluno_profile ap ON ap.user_id = u.id
           JOIN tecnicas t ON t.id = pt.tecnica_id AND t.ativa
          WHERE pt.status = 'dominado'
          ORDER BY pt.dominado_em, u.nome
          LIMIT 200`,
        )
      ).rows,
  );

  // ----------------------------------------------------- databook do aluno
  route(app, ctx, "GET", "/databook/alunos/:id", { params: aluno }, async (r, _s, _b, _q, p) => {
    staffOrSelf(r, p.id);
    const a = await perfil(db, p.id);
    const graduacao = graduacaoDoAluno(a);
    const [linhas, extra, trava] = await Promise.all([
      // Currículo inteiro da modalidade (todas as graduações): a trilha de faixas
      // mostra o que já passou e o que vem; a graduação atual vira o checklist.
      db.query(
        `SELECT rg.graduacao, rg.tipo, t.id, t.nome, t.categoria, t.descricao,
                pt.status, pt.vezes_estudada, pt.ultimo_estudo, pt.dominado_em, pt.validado_em,
                v.nome AS validado_por_nome, pt.observacao_professor,
                (SELECT count(*)::int FROM midias m
                  WHERE m.tecnica_id = t.id AND m.aluno_id IS NULL AND m.status = 'pronta') AS videos
           FROM requisitos_graduacao rg
           JOIN tecnicas t ON t.id = rg.tecnica_id
           LEFT JOIN progresso_tecnica pt ON pt.tecnica_id = t.id AND pt.user_id = $1
           LEFT JOIN users v ON v.id = pt.validado_por
          WHERE t.modalidade = $2 AND t.ativa
          ORDER BY rg.tipo, t.categoria, t.nome`,
        [a.id, a.modalidade],
      ),
      one(
        db,
        `SELECT
           (SELECT count(DISTINCT (check_in AT TIME ZONE 'America/Sao_Paulo')::date)::int
              FROM attendance WHERE user_id = $1 AND check_in >= now() - interval '30 days') AS presencas_30d,
           (SELECT count(*)::int FROM treinos
             WHERE user_id = $1 AND data > fn_hoje_sp() - 30) AS treinos_30d,
           (SELECT round(avg(rpe), 1)::float FROM treinos
             WHERE user_id = $1 AND data > fn_hoje_sp() - 30) AS rpe_medio_30d,
           (SELECT count(*)::int FROM metas WHERE user_id = $1 AND status = 'ativa') AS metas_ativas`,
        [a.id],
      ),
      travaLigada(db),
    ]);
    const ordem = graduacoesDa(a.modalidade);
    const atual = graduacao ? ordem.indexOf(graduacao) : -1;
    const proibidaEm = new Map<string, Set<string>>();
    for (const x of linhas.rows)
      if (x.tipo === "proibida")
        proibidaEm.set(x.id, (proibidaEm.get(x.id) ?? new Set()).add(x.graduacao));
    // Proibida na graduação atual: primeira graduação seguinte em que deixa de ser.
    const bloqueio = (id: string) => {
      if (!graduacao || !proibidaEm.get(id)?.has(graduacao))
        return { bloqueada: false, libera_em: null };
      const libera = ordem.slice(atual + 1).find((g) => !proibidaEm.get(id)!.has(g));
      return { bloqueada: true, libera_em: libera ?? null };
    };
    const item = (x: (typeof linhas.rows)[number]) => ({
      tecnica: { id: x.id, nome: x.nome, categoria: x.categoria, descricao: x.descricao },
      tipo: x.tipo,
      videos: x.videos,
      progresso: x.status
        ? {
            status: x.status,
            vezes_estudada: x.vezes_estudada,
            ultimo_estudo: x.ultimo_estudo,
            dominado_em: x.dominado_em,
            validado_em: x.validado_em,
            validado_por_nome: x.validado_por_nome,
            observacao_professor: x.observacao_professor,
          }
        : null,
    });
    const curriculo = linhas.rows
      .filter((x) => x.graduacao === graduacao && x.tipo !== "proibida")
      .map(item);
    const proibidas = linhas.rows
      .filter((x) => x.graduacao === graduacao && x.tipo === "proibida")
      .map((x) => ({
        id: x.id,
        nome: x.nome,
        categoria: x.categoria,
        descricao: x.descricao,
        libera_em: bloqueio(x.id).libera_em,
      }));
    // Trilha: graduações com currículo (e sempre a atual), na ordem da modalidade.
    const trilha =
      atual < 0
        ? []
        : ordem.flatMap((g, i) => {
            const itens = linhas.rows
              .filter((x) => x.graduacao === g && x.tipo !== "proibida")
              .map((x) => ({ ...item(x), ...bloqueio(x.id) }));
            if (!itens.length && i !== atual) return [];
            const posicao = i < atual ? "anterior" : i === atual ? "atual" : "futura";
            return [{ graduacao: g, posicao, itens }];
          });
    const conta = (tipo: string, status?: string) =>
      curriculo.filter((c) => c.tipo === tipo && (!status || c.progresso?.status === status))
        .length;
    const obrigatorias = conta("obrigatoria");
    const obrigatoriasValidadas = conta("obrigatoria", "validado");
    return {
      aluno: {
        id: a.id,
        nome: a.nome,
        foto_url: a.foto_url,
        modalidade: a.modalidade,
        faixa: a.faixa,
        graduacao_nivel: a.graduacao_nivel,
        nivel: a.nivel,
      },
      graduacao,
      curriculo,
      proibidas,
      trilha,
      resumo: {
        obrigatorias,
        obrigatorias_validadas: obrigatoriasValidadas,
        recomendadas: conta("recomendada"),
        recomendadas_validadas: conta("recomendada", "validado"),
        estudando: curriculo.filter((c) => c.progresso?.status === "estudando").length,
        aguardando_validacao: curriculo.filter((c) => c.progresso?.status === "dominado").length,
        apto_graduacao: obrigatoriasValidadas === obrigatorias,
        trava_graduacao: trava,
        presencas_30d: extra.presencas_30d,
        treinos_30d: extra.treinos_30d,
        rpe_medio_30d: extra.rpe_medio_30d,
        metas_ativas: extra.metas_ativas,
      },
    };
  });

  // ------------------------------------------------------ checklist (aluno)
  route(
    app,
    ctx,
    "POST",
    "/databook/alunos/:id/tecnicas/:tecnica_id/estudo",
    { role: "aluno", params: alunoTecnica },
    async (r, _s, _b, _q, p) => {
      somenteOAluno(r, p.id);
      return db.transaction(async (tx) => {
        const a = await perfil(tx, p.id);
        await tecnicaDoAluno(tx, a, p.tecnica_id);
        const { hoje } = await one(tx, "SELECT fn_hoje_sp()::text AS hoje");
        await registrarEstudo(tx, a.id, [p.tecnica_id], hoje);
        return one(tx, progressoSQL, [a.id, p.tecnica_id]);
      });
    },
  );

  route(
    app,
    ctx,
    "PUT",
    "/databook/alunos/:id/tecnicas/:tecnica_id",
    {
      role: "aluno",
      params: alunoTecnica,
      body: z.strictObject({ status: z.enum(["estudando", "dominado"]) }),
    },
    async (r, _s, b, _q, p) => {
      somenteOAluno(r, p.id);
      return db.transaction(async (tx) => {
        const a = await perfil(tx, p.id);
        await tecnicaDoAluno(tx, a, p.tecnica_id);
        const atual = await one(
          tx,
          "SELECT status FROM progresso_tecnica WHERE user_id = $1 AND tecnica_id = $2 FOR UPDATE",
          [a.id, p.tecnica_id],
        );
        if (atual?.status === "validado")
          fail(409, "TECNICA_JA_VALIDADA", "O professor já validou esta técnica.");
        // "Já domino" entra na fila do professor; voltar a "estudando" sai dela.
        await tx.query(
          `INSERT INTO progresso_tecnica (user_id, tecnica_id, status, dominado_em)
           VALUES ($1, $2, $3::progresso_status, CASE WHEN $3::progresso_status = 'dominado' THEN now() END)
           ON CONFLICT (user_id, tecnica_id) DO UPDATE SET
             status = EXCLUDED.status,
             dominado_em = CASE WHEN EXCLUDED.status = 'dominado'
                                THEN coalesce(progresso_tecnica.dominado_em, now()) END,
             updated_at = now()`,
          [a.id, p.tecnica_id, b.status],
        );
        return one(tx, progressoSQL, [a.id, p.tecnica_id]);
      });
    },
  );

  // ------------------------------------------- validação (professor/gestor)
  route(
    app,
    ctx,
    "POST",
    "/databook/alunos/:id/tecnicas/:tecnica_id/validacao",
    {
      role: STAFF,
      params: alunoTecnica,
      body: z.strictObject({ observacao: text(500).optional() }),
    },
    async (r, _s, b, _q, p) =>
      db.transaction(async (tx) => {
        const a = await perfil(tx, p.id);
        await tecnicaDoAluno(tx, a, p.tecnica_id);
        // Vale também sem o aluno ter marcado nada: o professor viu no tatame.
        await tx.query(
          `INSERT INTO progresso_tecnica (user_id, tecnica_id, status, validado_em, validado_por, observacao_professor)
           VALUES ($1, $2, 'validado', now(), $3, $4)
           ON CONFLICT (user_id, tecnica_id) DO UPDATE SET
             status = 'validado', validado_em = now(), validado_por = $3,
             observacao_professor = coalesce($4, progresso_tecnica.observacao_professor),
             updated_at = now()`,
          [a.id, p.tecnica_id, r.account.id, b.observacao ?? null],
        );
        return one(tx, progressoSQL, [a.id, p.tecnica_id]);
      }),
  );

  route(
    app,
    ctx,
    "POST",
    "/databook/alunos/:id/tecnicas/:tecnica_id/devolucao",
    {
      role: STAFF,
      params: alunoTecnica,
      // Devolver sem dizer o que ajustar não ajuda o aluno.
      body: z.strictObject({ observacao: text(500) }),
    },
    async (r, _s, b, _q, p) =>
      db.transaction(async (tx) => {
        const a = await perfil(tx, p.id);
        await tecnicaDoAluno(tx, a, p.tecnica_id);
        found(
          await one(
            tx,
            `UPDATE progresso_tecnica SET status = 'estudando', dominado_em = NULL,
                    validado_em = NULL, validado_por = $3, observacao_professor = $4, updated_at = now()
              WHERE user_id = $1 AND tecnica_id = $2 RETURNING 1`,
            [a.id, p.tecnica_id, r.account.id, b.observacao],
          ),
        );
        return one(tx, progressoSQL, [a.id, p.tecnica_id]);
      }),
  );

  // ----------------------------------------------------------------- treinos
  route(
    app,
    ctx,
    "GET",
    "/databook/alunos/:id/treinos",
    { params: aluno, query: z.strictObject(page) },
    async (r, _s, _b, q, p) => {
      staffOrSelf(r, p.id);
      await perfil(db, p.id);
      return paginate(
        db,
        `SELECT tr.id, tr.data, tr.rpe, tr.duracao_min, tr.anotacoes, tr.created_at,
                coalesce((SELECT json_agg(json_build_object('id', t.id, 'nome', t.nome) ORDER BY t.nome)
                            FROM treino_tecnicas tt JOIN tecnicas t ON t.id = tt.tecnica_id
                           WHERE tt.treino_id = tr.id), '[]'::json) AS tecnicas
           FROM treinos tr WHERE tr.user_id = $1
          ORDER BY tr.data DESC, tr.created_at DESC`,
        [p.id],
        q,
      );
    },
  );

  route(
    app,
    ctx,
    "POST",
    "/databook/alunos/:id/treinos",
    {
      role: "aluno",
      params: aluno,
      body: z.strictObject({
        data: date,
        rpe: z.number().int().min(1).max(10),
        duracao_min: z.number().int().min(1).max(600).nullable().optional(),
        anotacoes: text(2000).nullable().optional(),
        tecnicas: z
          .array(uuid)
          .max(10)
          .refine((l) => new Set(l).size === l.length, "Técnica repetida.")
          .default([]),
      }),
    },
    async (r, reply, b, _q, p) => {
      somenteOAluno(r, p.id);
      const criado = await db.transaction(async (tx) => {
        const a = await perfil(tx, p.id);
        const janela = await one(
          tx,
          `SELECT $1::date <= fn_hoje_sp() AS nao_futuro,
                  $1::date >= fn_hoje_sp() - $2::int AS recente`,
          [b.data, TREINO_DIAS_RETROATIVOS],
        );
        if (!janela.nao_futuro) fail(400, "VALIDATION_ERROR", "O treino não pode ser no futuro.");
        if (!janela.recente)
          fail(
            400,
            "VALIDATION_ERROR",
            `Registre treinos dos últimos ${TREINO_DIAS_RETROATIVOS} dias.`,
          );
        for (const t of b.tecnicas) await tecnicaDoAluno(tx, a, t);
        const { id } = await one(
          tx,
          `INSERT INTO treinos (user_id, data, rpe, duracao_min, anotacoes)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [a.id, b.data, b.rpe, b.duracao_min ?? null, b.anotacoes ?? null],
        );
        if (b.tecnicas.length)
          await tx.query(
            "INSERT INTO treino_tecnicas (treino_id, tecnica_id) SELECT $1, unnest($2::uuid[])",
            [id, b.tecnicas],
          );
        // Técnica treinada conta como estudada naquele dia.
        await registrarEstudo(tx, a.id, b.tecnicas, b.data);
        return one(
          tx,
          `SELECT tr.id, tr.data, tr.rpe, tr.duracao_min, tr.anotacoes, tr.created_at,
                  coalesce((SELECT json_agg(json_build_object('id', t.id, 'nome', t.nome) ORDER BY t.nome)
                              FROM treino_tecnicas tt JOIN tecnicas t ON t.id = tt.tecnica_id
                             WHERE tt.treino_id = tr.id), '[]'::json) AS tecnicas
             FROM treinos tr WHERE tr.id = $1`,
          [id],
        );
      });
      return reply.code(201).send(criado);
    },
  );

  route(
    app,
    ctx,
    "DELETE",
    "/databook/alunos/:id/treinos/:treino_id",
    { role: "aluno", params: z.strictObject({ id: uuid, treino_id: uuid }) },
    async (r, reply, _b, _q, p) => {
      somenteOAluno(r, p.id);
      found(
        await one(db, "DELETE FROM treinos WHERE id = $1 AND user_id = $2 RETURNING 1", [
          p.treino_id,
          p.id,
        ]),
      );
      return reply.code(204).send();
    },
  );

  // ------------------------------------------------------------------- metas
  const metas = (tx: DB, alunoId: string) =>
    tx
      .query(
        `${metaSQL} WHERE m.user_id = $1
          ORDER BY (m.status = 'ativa') DESC, m.created_at DESC LIMIT 50`,
        [alunoId],
      )
      .then((x) => x.rows);
  const meta = async (tx: DB, alunoId: string, metaId: string) =>
    found(await one(tx, `${metaSQL} WHERE m.id = $1 AND m.user_id = $2`, [metaId, alunoId]));

  route(
    app,
    ctx,
    "GET",
    "/databook/alunos/:id/metas",
    { params: aluno },
    async (r, _s, _b, _q, p) => {
      staffOrSelf(r, p.id);
      await perfil(db, p.id);
      return metas(db, p.id);
    },
  );

  route(
    app,
    ctx,
    "POST",
    "/databook/alunos/:id/metas",
    {
      params: aluno,
      body: z.strictObject({
        titulo: text(120).min(3),
        descricao: text(1000).nullable().optional(),
        tecnica_id: uuid.nullable().optional(),
        prazo: date.nullable().optional(),
      }),
    },
    async (r, reply, b, _q, p) => {
      staffOrSelf(r, p.id);
      const criada = await db.transaction(async (tx) => {
        // Serializa com outras criações do mesmo aluno (limite de ativas).
        await tx.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [p.id]);
        const a = await perfil(tx, p.id);
        if (b.tecnica_id) await tecnicaDoAluno(tx, a, b.tecnica_id);
        if (b.prazo) {
          const ok = await one(tx, "SELECT $1::date >= fn_hoje_sp() AS ok", [b.prazo]);
          if (!ok.ok) fail(400, "VALIDATION_ERROR", "O prazo não pode estar no passado.");
        }
        const { n } = await one(
          tx,
          "SELECT count(*)::int AS n FROM metas WHERE user_id = $1 AND status = 'ativa'",
          [a.id],
        );
        if (n >= METAS_ATIVAS_MAX)
          fail(
            409,
            "LIMITE_METAS",
            `Já são ${METAS_ATIVAS_MAX} metas ativas. Conclua ou arquive uma antes de criar outra.`,
          );
        const { id } = await one(
          tx,
          `INSERT INTO metas (user_id, titulo, descricao, tecnica_id, prazo, criada_por)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [
            a.id,
            b.titulo,
            b.descricao ?? null,
            b.tecnica_id ?? null,
            b.prazo ?? null,
            r.account.id,
          ],
        );
        return meta(tx, a.id, id);
      });
      return reply.code(201).send(criada);
    },
  );

  route(
    app,
    ctx,
    "PATCH",
    "/databook/alunos/:id/metas/:meta_id",
    {
      params: z.strictObject({ id: uuid, meta_id: uuid }),
      body: z
        .strictObject({
          titulo: text(120).min(3).optional(),
          descricao: text(1000).nullable().optional(),
          prazo: date.nullable().optional(),
          status: z.enum(["ativa", "concluida", "arquivada"]).optional(),
        })
        .refine((b) => Object.keys(b).length > 0, "Nada para alterar."),
    },
    async (r, _s, b, _q, p) => {
      staffOrSelf(r, p.id);
      return db.transaction(async (tx) => {
        found(
          await one(tx, "SELECT id FROM metas WHERE id = $1 AND user_id = $2 FOR UPDATE", [
            p.meta_id,
            p.id,
          ]),
        );
        await tx.query(
          `UPDATE metas SET
             titulo = coalesce($3, titulo),
             descricao = CASE WHEN $4::boolean THEN $5::text ELSE descricao END,
             prazo = CASE WHEN $6::boolean THEN $7::date ELSE prazo END,
             status = coalesce($8::meta_status, status),
             progresso = CASE WHEN $8::meta_status = 'concluida' THEN 100 ELSE progresso END,
             concluida_em = CASE WHEN $8::meta_status IS NULL THEN concluida_em
                                 WHEN $8::meta_status = 'concluida' THEN coalesce(concluida_em, now()) END,
             updated_at = now()
           WHERE id = $1 AND user_id = $2`,
          [
            p.meta_id,
            p.id,
            b.titulo ?? null,
            b.descricao !== undefined,
            b.descricao ?? null,
            b.prazo !== undefined,
            b.prazo ?? null,
            b.status ?? null,
          ],
        );
        return meta(tx, p.id, p.meta_id);
      });
    },
  );

  route(
    app,
    ctx,
    "POST",
    "/databook/alunos/:id/metas/:meta_id/registros",
    {
      params: z.strictObject({ id: uuid, meta_id: uuid }),
      body: z.strictObject({
        progresso: z.number().int().min(0).max(100),
        nota: text(500).nullable().optional(),
      }),
    },
    async (r, reply, b, _q, p) => {
      staffOrSelf(r, p.id);
      const atualizada = await db.transaction(async (tx) => {
        const m = found(
          await one(tx, "SELECT status FROM metas WHERE id = $1 AND user_id = $2 FOR UPDATE", [
            p.meta_id,
            p.id,
          ]),
        );
        if (m.status !== "ativa")
          fail(409, "META_ENCERRADA", "Reabra a meta para registrar evolução.");
        await tx.query(
          "INSERT INTO meta_registros (meta_id, progresso, nota, registrado_por) VALUES ($1, $2, $3, $4)",
          [p.meta_id, b.progresso, b.nota ?? null, r.account.id],
        );
        // 100% conclui a meta.
        await tx.query(
          `UPDATE metas SET progresso = $2::smallint,
                  status = CASE WHEN $2::smallint = 100 THEN 'concluida'::meta_status ELSE status END,
                  concluida_em = CASE WHEN $2::smallint = 100 THEN now() ELSE concluida_em END,
                  updated_at = now()
            WHERE id = $1`,
          [p.meta_id, b.progresso],
        );
        return meta(tx, p.id, p.meta_id);
      });
      return reply.code(201).send(atualizada);
    },
  );

  // ------------------------------------------------------------------ vídeos
  const exigirArmazenamento = () => {
    if (!armazenamento)
      fail(
        503,
        "VIDEOS_INDISPONIVEIS",
        "O envio de vídeos ainda não foi configurado pela academia.",
      );
    return armazenamento;
  };

  route(
    app,
    ctx,
    "GET",
    "/databook/midias",
    { query: z.strictObject({ tecnica_id: uuid.optional() }) },
    async (_r, _s, _b, q) => {
      if (!armazenamento) return [];
      const { rows } = await db.query(
        `${midiaSQL}
          WHERE md.aluno_id IS NULL AND md.status = 'pronta'
            AND ($1::uuid IS NULL OR md.tecnica_id = $1)
          ORDER BY md.created_at DESC LIMIT 100`,
        [q.tecnica_id ?? null],
      );
      return rows.map(comUrl);
    },
  );

  route(
    app,
    ctx,
    "GET",
    "/databook/alunos/:id/midias",
    { params: aluno },
    async (r, _s, _b, _q, p) => {
      staffOrSelf(r, p.id);
      await perfil(db, p.id);
      if (!armazenamento) return [];
      const { rows } = await db.query(
        `${midiaSQL} WHERE md.aluno_id = $1 AND md.status = 'pronta' ORDER BY md.created_at DESC`,
        [p.id],
      );
      return rows.map(comUrl);
    },
  );

  route(
    app,
    ctx,
    "POST",
    "/databook/midias",
    {
      body: z.strictObject({
        // null = demonstração da academia (só a equipe envia)
        aluno_id: uuid.nullable(),
        tecnica_id: uuid.nullable().optional(),
        titulo: text(120).min(2),
        mime: z.enum(VIDEO_MIMES),
        tamanho: z.number().int().min(1).max(VIDEO_MAX_BYTES, "Vídeo acima de 100 MB."),
      }),
    },
    async (r, reply, b) => {
      const s = exigirArmazenamento();
      if (b.aluno_id === null) {
        if (!STAFF.includes(r.account.role))
          fail(403, "SEM_PERMISSAO", "Só a equipe envia demonstrações da academia.");
      } else staffOrSelf(r, b.aluno_id);
      const envio = await db.transaction(async (tx) => {
        // Os limites são contados por aluno (30 vídeos) e por quem envia (3 em
        // aberto): trava as duas contas antes de contar, senão pedidos simultâneos
        // leem a mesma contagem e passam do limite. Um só comando, em ordem fixa
        // de id, para dois envios cruzados nunca esperarem um pelo outro.
        await tx.query("SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [
          [...new Set([r.account.id, b.aluno_id].filter(Boolean))],
        ]);
        if (b.aluno_id) {
          const a = await perfil(tx, b.aluno_id);
          if (b.tecnica_id) await tecnicaDoAluno(tx, a, b.tecnica_id);
          const { n } = await one(tx, "SELECT count(*)::int AS n FROM midias WHERE aluno_id = $1", [
            a.id,
          ]);
          if (n >= VIDEOS_POR_ALUNO)
            fail(
              409,
              "LIMITE_VIDEOS",
              `Limite de ${VIDEOS_POR_ALUNO} vídeos por aluno. Apague um antigo para enviar outro.`,
            );
        } else if (b.tecnica_id)
          found(await one(tx, "SELECT id FROM tecnicas WHERE id = $1", [b.tecnica_id]));
        // Envios abandonados (aba fechada no meio) não acumulam: no máximo 3 em aberto.
        const { abertos } = await one(
          tx,
          `SELECT count(*)::int AS abertos FROM midias
            WHERE enviado_por = $1 AND status = 'enviando' AND created_at > now() - interval '1 hour'`,
          [r.account.id],
        );
        if (abertos >= 3)
          fail(429, "MUITOS_ENVIOS", "Termine os envios em andamento antes de começar outro.");
        const chave = `databook/${b.aluno_id ?? "academia"}/${randomUUID()}.${VIDEO_EXTENSAO[b.mime]}`;
        const { id } = await one(
          tx,
          `INSERT INTO midias (chave, aluno_id, tecnica_id, titulo, mime, tamanho, enviado_por)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [chave, b.aluno_id, b.tecnica_id ?? null, b.titulo, b.mime, b.tamanho, r.account.id],
        );
        return { id, chave };
      });
      return reply.code(201).send({
        midia_id: envio.id,
        upload: {
          url: s.urlEnvio(envio.chave, b.mime, b.tamanho),
          method: "PUT",
          headers: { "Content-Type": b.mime },
        },
      });
    },
  );

  route(
    app,
    ctx,
    "POST",
    "/databook/midias/:id/confirmar",
    { params: aluno },
    async (r, _s, _b, _q, p) => {
      const s = exigirArmazenamento();
      const m = found(
        await one(
          db,
          "SELECT id, chave, mime, tamanho::int AS tamanho, status FROM midias WHERE id = $1 AND enviado_por = $2",
          [p.id, r.account.id],
        ),
      );
      if (m.status === "enviando") {
        const objeto = await s.consultar(m.chave);
        if (!objeto)
          fail(
            409,
            "ENVIO_INCOMPLETO",
            "O vídeo ainda não chegou ao armazenamento. Tente de novo.",
          );
        if (objeto.tamanho !== m.tamanho || objeto.mime !== m.mime) {
          // Arquivo diferente do declarado: some com ele e com o registro.
          await s.remover(m.chave);
          await db.query("DELETE FROM midias WHERE id = $1", [m.id]);
          fail(400, "ARQUIVO_DIFERENTE", "O arquivo enviado não confere com o declarado.");
        }
        await db.query(
          "UPDATE midias SET status = 'pronta' WHERE id = $1 AND status = 'enviando'",
          [m.id],
        );
      }
      return comUrl(found(await one(db, `${midiaSQL} WHERE md.id = $1`, [m.id])));
    },
  );

  route(
    app,
    ctx,
    "PATCH",
    "/databook/midias/:id/feedback",
    { role: STAFF, params: aluno, body: z.strictObject({ feedback: text(2000).nullable() }) },
    async (r, _s, b, _q, p) => {
      exigirArmazenamento();
      found(
        await one(
          db,
          `UPDATE midias SET feedback = $2::text,
                  feedback_por = CASE WHEN $2::text IS NULL THEN NULL ELSE $3::uuid END,
                  feedback_em = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END
            WHERE id = $1 AND aluno_id IS NOT NULL AND status = 'pronta' RETURNING id`,
          [p.id, b.feedback, r.account.id],
        ),
      );
      return comUrl(found(await one(db, `${midiaSQL} WHERE md.id = $1`, [p.id])));
    },
  );

  route(
    app,
    ctx,
    "DELETE",
    "/databook/midias/:id",
    { params: aluno },
    async (r, reply, _b, _q, p) => {
      const s = exigirArmazenamento();
      const m = found(
        await one(db, "SELECT id, chave, aluno_id, enviado_por FROM midias WHERE id = $1", [p.id]),
      );
      const equipe = STAFF.includes(r.account.role);
      // Aluno: só os vídeos do próprio Databook. Equipe: qualquer um.
      if (!equipe && m.aluno_id !== r.account.id)
        fail(404, "NAO_ENCONTRADO", "Registro não encontrado.");
      await s.remover(m.chave);
      await db.query("DELETE FROM midias WHERE id = $1", [m.id]);
      return reply.code(204).send();
    },
  );
}
