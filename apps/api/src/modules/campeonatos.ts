/**
 * Campeonatos (0012): eventos, categorias e inscrições pelo app.
 *
 *   GET    /campeonatos                          equipe: todos (?periodo=proximos|passados|todos)
 *                                                aluno: só os próximos em que é elegível
 *                                                (ou já inscrito), só com as categorias dele
 *   GET    /campeonatos/:id                      evento + categorias + inscritos      equipe
 *   POST   /campeonatos                          cria (com categorias opcionais)      equipe
 *   PATCH  /campeonatos/:id                      edita                                equipe
 *   DELETE /campeonatos/:id                      apaga (sem inscrição viva)           admin
 *   POST   /campeonatos/:id/categorias           nova categoria                       equipe
 *   PATCH  /campeonatos/:id/categorias/:cat      edita categoria                      equipe
 *   DELETE /campeonatos/:id/categorias/:cat      apaga (sem inscrição viva)           equipe
 *   POST   /campeonatos/inscricoes               aluno se inscreve numa categoria     aluno
 *   PATCH  /campeonatos/inscricoes/:id           aluno: cancela a própria
 *                                                equipe: confirma/cancela, marca pago
 *
 * Elegibilidade (filtrada no servidor, nunca no front): modalidade do aluno,
 * faixa pela cor normalizada (src/lib/faixas.ts), nível (outras modalidades),
 * gênero e idade no ano do evento (regra IBJJF/CBJJ). NULL na categoria = sem
 * restrição. Peso é só informativo: a pesagem é no dia.
 */
import { z } from "zod";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { one, type DB } from "../db.js";
import { route, uuid, text, date, modality, fail, found, STAFF, type Context } from "../http.js";
import { FAIXAS_CATEGORIA, faixaCategoria } from "../../../../src/lib/faixas.js";

const NIVEIS = ["iniciante", "intermediario", "avancado"] as const;
const peso = z
  .string()
  .regex(/^\d{2,3}(\.\d{1,2})?$/, "Peso em kg, ex.: 76.5")
  .refine((v) => Number(v) >= 10 && Number(v) <= 300, "Peso entre 10 e 300 kg.");
const idade = z.number().int().min(0).max(120);

const nomeCategoria = text(100).refine((v) => v.length >= 2, "Nome da categoria muito curto.");
const faixaCat = z.enum(FAIXAS_CATEGORIA).nullable();
const nivelCat = z.enum(NIVEIS).nullable();
const generoCat = z.enum(["masculino", "feminino"]).nullable();
const vagasCat = z.number().int().min(1).max(10000).nullable();
/** Criação: o que não vier é "sem restrição" (null). */
const categoriaCampos = z.strictObject({
  nome: nomeCategoria,
  faixa: faixaCat.default(null),
  nivel: nivelCat.default(null),
  genero: generoCat.default(null),
  idade_minima: idade.nullable().default(null),
  idade_maxima: idade.nullable().default(null),
  peso_minimo: peso.nullable().default(null),
  peso_maximo: peso.nullable().default(null),
  vagas: vagasCat.default(null),
});
/**
 * Edição parcial: SEM defaults. Campo ausente não muda; null limpa. (Um
 * .partial() sobre os campos com .default(null) zeraria o que não veio.)
 */
const categoriaEdicao = z
  .strictObject({
    nome: nomeCategoria.optional(),
    faixa: faixaCat.optional(),
    nivel: nivelCat.optional(),
    genero: generoCat.optional(),
    idade_minima: idade.nullable().optional(),
    idade_maxima: idade.nullable().optional(),
    peso_minimo: peso.nullable().optional(),
    peso_maximo: peso.nullable().optional(),
    vagas: vagasCat.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nada para alterar.");
type Categoria = z.infer<typeof categoriaCampos>;

function validarCategoria(c: Partial<Categoria>, modalidade: string) {
  if (modalidade === "jiu_jitsu" && c.nivel)
    fail(400, "CATEGORIA_INVALIDA", "Jiu-Jitsu usa faixa, não nível.");
  if (modalidade !== "jiu_jitsu" && c.faixa)
    fail(400, "CATEGORIA_INVALIDA", "Só o Jiu-Jitsu usa faixa; use o nível.");
  if (c.idade_minima != null && c.idade_maxima != null && c.idade_minima > c.idade_maxima)
    fail(400, "CATEGORIA_INVALIDA", "Idade mínima maior que a máxima.");
  if (c.peso_minimo != null && c.peso_maximo != null && +c.peso_minimo > +c.peso_maximo)
    fail(400, "CATEGORIA_INVALIDA", "Peso mínimo maior que o máximo.");
}

const link = z
  .string()
  .trim()
  .max(500)
  .regex(/^https?:\/\//, "O link precisa começar com https://");

const campeonatoCampos = {
  nome: text(120).refine((v) => v.length >= 3, "Nome do campeonato muito curto."),
  modalidade: modality.default("jiu_jitsu"),
  data_evento: date,
  localizacao: text(200),
  regras: z.string().trim().max(5000).nullable().default(null),
  link_inscricao: link.nullable().default(null),
  data_limite_inscricao: date.nullable().default(null),
};

const CAMPEONATO_SQL = `SELECT c.*, u.nome AS criado_por_nome,
       (SELECT count(*)::int FROM categorias_campeonato k WHERE k.campeonato_id = c.id) AS total_categorias,
       (SELECT count(*)::int FROM inscricoes_campeonato i
          JOIN categorias_campeonato k ON k.id = i.categoria_id
         WHERE k.campeonato_id = c.id AND i.status <> 'cancelada') AS total_inscritos,
       fn_hoje_sp() <= coalesce(c.data_limite_inscricao, c.data_evento - 1) AS inscricoes_abertas
  FROM campeonatos c LEFT JOIN users u ON u.id = c.criado_por`;

const INSCRITOS = `(SELECT count(*)::int FROM inscricoes_campeonato i
                     WHERE i.categoria_id = k.id AND i.status <> 'cancelada')`;

/**
 * Trava categorias (FOR UPDATE, em ordem de id para não haver deadlock) e
 * devolve quantas travou. Toda operação que conta inscrições para decidir
 * (vagas, apagar) chama isto ANTES e conta num comando SEPARADO.
 *
 * Por quê: em READ COMMITTED cada comando enxerga o banco como estava quando
 * COMEÇOU. Num único "SELECT ..., (SELECT count(...)) ... FOR UPDATE", quem
 * espera o lock recebe a contagem de antes da espera: o Postgres relê só a
 * linha travada, não a subconsulta. Dois alunos disputando a última vaga
 * leriam 0 inscritos e os dois entrariam. Com o lock num comando e a contagem
 * no seguinte, o segundo já vê a inscrição do primeiro.
 *
 * `where` é sempre um literal deste módulo (nunca entrada do cliente).
 */
async function travarCategorias(tx: DB, where: string, values: unknown[]): Promise<number> {
  const { rowCount } = await tx.query(
    `SELECT id FROM categorias_campeonato WHERE ${where} ORDER BY id FOR UPDATE`,
    values,
  );
  return rowCount ?? 0;
}

/**
 * Predicado SQL de elegibilidade de um aluno para a categoria `k` do campeonato
 * `c`. Parâmetros a partir de $n: modalidade, faixa (cor), nível, gênero, nascimento.
 */
const elegivel = (n: number) => `c.modalidade = $${n}::modalidade
  AND (k.faixa IS NULL OR k.faixa = $${n + 1}::text)
  AND (k.nivel IS NULL OR k.nivel = $${n + 2}::nivel_tecnico)
  AND (k.genero IS NULL OR k.genero::text = $${n + 3}::text)
  AND ((k.idade_minima IS NULL AND k.idade_maxima IS NULL)
       OR ($${n + 4}::date IS NOT NULL
           AND extract(year FROM c.data_evento)::int - extract(year FROM $${n + 4}::date)::int
               BETWEEN coalesce(k.idade_minima, 0) AND coalesce(k.idade_maxima, 200)))`;

/** Dados do aluno que entram na elegibilidade, na ordem de `elegivel()`. */
async function perfilAluno(db: DB, userId: string) {
  const p = found(
    await one(
      db,
      `SELECT u.status, p.modalidade, p.faixa, p.nivel, p.genero, p.data_nascimento::text
         FROM users u JOIN aluno_profile p ON p.user_id = u.id
        WHERE u.id = $1 AND u.role = 'aluno'`,
      [userId],
    ),
  );
  return {
    status: p.status as string,
    params: [
      p.modalidade,
      p.modalidade === "jiu_jitsu" ? faixaCategoria(p.faixa) : null,
      p.nivel ?? null,
      p.genero ?? null,
      p.data_nascimento ?? null,
    ],
  };
}

async function detalhe(db: DB, id: string) {
  const campeonato = found(await one(db, `${CAMPEONATO_SQL} WHERE c.id = $1`, [id]));
  const categorias = (
    await db.query(
      `SELECT k.*, ${INSCRITOS} AS inscritos FROM categorias_campeonato k
        WHERE k.campeonato_id = $1 ORDER BY lower(k.nome), k.id`,
      [id],
    )
  ).rows;
  const inscricoes = (
    await db.query(
      `SELECT i.id, i.categoria_id, k.nome AS categoria_nome, i.user_id, u.nome AS aluno_nome,
              p.faixa, p.graduacao_nivel, i.status, i.pago, i.created_at
         FROM inscricoes_campeonato i
         JOIN categorias_campeonato k ON k.id = i.categoria_id
         JOIN users u ON u.id = i.user_id
         JOIN aluno_profile p ON p.user_id = i.user_id
        WHERE k.campeonato_id = $1
        ORDER BY i.status = 'cancelada', lower(k.nome), u.nome, i.id`,
      [id],
    )
  ).rows;
  return { ...campeonato, categorias, inscricoes };
}

async function inserirCategoria(tx: DB, campeonatoId: string, c: Categoria) {
  return one(
    tx,
    `INSERT INTO categorias_campeonato (campeonato_id, nome, faixa, nivel, genero,
       idade_minima, idade_maxima, peso_minimo, peso_maximo, vagas)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [
      campeonatoId,
      c.nome,
      c.faixa,
      c.nivel,
      c.genero,
      c.idade_minima,
      c.idade_maxima,
      c.peso_minimo,
      c.peso_maximo,
      c.vagas,
    ],
  );
}

const ehEquipe = (r: FastifyRequest) => STAFF.includes(r.account.role);

export function campeonatosRoutes(app: FastifyInstance, ctx: Context) {
  const { db } = ctx;
  const params = z.strictObject({ id: uuid });
  const catParams = z.strictObject({ id: uuid, categoria_id: uuid });

  // ---- Listagem: a equipe vê tudo; o aluno, só o que pode disputar ----
  route(
    app,
    ctx,
    "GET",
    "/campeonatos",
    {
      query: z.strictObject({
        periodo: z.enum(["proximos", "passados", "todos"]).default("proximos"),
      }),
    },
    async (r, _s, _b, q) => {
      if (ehEquipe(r)) {
        const filtro = {
          proximos: "c.data_evento >= fn_hoje_sp()",
          passados: "c.data_evento < fn_hoje_sp()",
          todos: "true",
        }[q.periodo];
        const ordem = q.periodo === "proximos" ? "ASC" : "DESC";
        return (
          await db.query(`${CAMPEONATO_SQL} WHERE ${filtro} ORDER BY c.data_evento ${ordem}, c.id`)
        ).rows;
      }
      // Aluno: só eventos futuros, só as categorias em que é elegível ou já
      // está inscrito. O filtro roda no banco; o front nunca recebe o resto.
      const aluno = await perfilAluno(db, r.account.id);
      return (
        await db.query(
          `SELECT c.id, c.nome, c.modalidade, c.data_evento, c.localizacao, c.regras,
                  c.link_inscricao, c.data_limite_inscricao,
                  fn_hoje_sp() <= coalesce(c.data_limite_inscricao, c.data_evento - 1)
                    AS inscricoes_abertas,
                  json_agg(json_build_object(
                    'id', k.id, 'nome', k.nome, 'faixa', k.faixa, 'nivel', k.nivel,
                    'genero', k.genero, 'idade_minima', k.idade_minima,
                    'idade_maxima', k.idade_maxima, 'peso_minimo', k.peso_minimo,
                    'peso_maximo', k.peso_maximo, 'vagas', k.vagas,
                    'inscritos', ${INSCRITOS},
                    'minha_inscricao', CASE WHEN mi.id IS NULL THEN NULL ELSE json_build_object(
                      'id', mi.id, 'status', mi.status, 'pago', mi.pago) END)
                    ORDER BY lower(k.nome), k.id) AS categorias
             FROM campeonatos c
             JOIN categorias_campeonato k ON k.campeonato_id = c.id
             LEFT JOIN inscricoes_campeonato mi
               ON mi.categoria_id = k.id AND mi.user_id = $1 AND mi.status <> 'cancelada'
            WHERE c.data_evento >= fn_hoje_sp()
              AND (mi.id IS NOT NULL OR (${elegivel(2)}))
            GROUP BY c.id
            ORDER BY c.data_evento, c.id`,
          [r.account.id, ...aluno.params],
        )
      ).rows;
    },
  );

  route(app, ctx, "GET", "/campeonatos/:id", { role: STAFF, params }, (_r, _s, _b, _q, p) =>
    detalhe(db, p.id),
  );

  route(
    app,
    ctx,
    "POST",
    "/campeonatos",
    {
      role: STAFF,
      body: z
        .strictObject({
          ...campeonatoCampos,
          categorias: z.array(categoriaCampos).max(100).optional(),
        })
        .refine((v) => !v.data_limite_inscricao || v.data_limite_inscricao <= v.data_evento, {
          message: "O prazo de inscrição não pode passar da data do evento.",
          path: ["data_limite_inscricao"],
        }),
    },
    async (r, reply, b) => {
      for (const c of b.categorias ?? []) validarCategoria(c, b.modalidade);
      const id = await db.transaction(async (tx) => {
        const { id } = await one(
          tx,
          `INSERT INTO campeonatos (nome, modalidade, data_evento, localizacao, regras,
             link_inscricao, data_limite_inscricao, criado_por)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            b.nome,
            b.modalidade,
            b.data_evento,
            b.localizacao,
            b.regras || null,
            b.link_inscricao || null,
            b.data_limite_inscricao,
            r.account.id,
          ],
        );
        for (const c of b.categorias ?? []) await inserirCategoria(tx, id, c);
        return id;
      });
      return reply.code(201).send(await detalhe(db, id));
    },
  );

  route(
    app,
    ctx,
    "PATCH",
    "/campeonatos/:id",
    {
      role: STAFF,
      params,
      body: z
        .strictObject({
          nome: campeonatoCampos.nome.optional(),
          modalidade: modality.optional(),
          data_evento: date.optional(),
          localizacao: campeonatoCampos.localizacao.optional(),
          regras: z.string().trim().max(5000).nullable().optional(),
          link_inscricao: link.nullable().optional(),
          data_limite_inscricao: date.nullable().optional(),
        })
        .refine((v) => Object.keys(v).length > 0, "Nada para alterar."),
    },
    async (_r, _s, b, _q, p) => {
      await db.transaction(async (tx) => {
        const atual = found(
          await one(tx, "SELECT modalidade FROM campeonatos WHERE id = $1 FOR UPDATE", [p.id]),
        );
        if (b.modalidade && b.modalidade !== atual.modalidade) {
          const temCategoria = await one(
            tx,
            "SELECT 1 FROM categorias_campeonato WHERE campeonato_id = $1 LIMIT 1",
            [p.id],
          );
          if (temCategoria)
            fail(
              409,
              "MODALIDADE_COM_CATEGORIAS",
              "Remova as categorias antes de trocar a modalidade do campeonato.",
            );
        }
        const sets: string[] = [];
        const values: unknown[] = [p.id];
        for (const [k, v] of Object.entries(b)) {
          values.push(k === "regras" || k === "link_inscricao" ? v || null : v);
          sets.push(`${k} = $${values.length}`);
        }
        // nomes de coluna vêm do schema Zod estrito (nunca do cliente)
        await tx.query(`UPDATE campeonatos SET ${sets.join(", ")} WHERE id = $1`, values);
      });
      return detalhe(db, p.id);
    },
  );

  route(
    app,
    ctx,
    "DELETE",
    "/campeonatos/:id",
    { role: "admin", params },
    async (_r, reply, _b, _q, p) => {
      await db.transaction(async (tx) => {
        found(await one(tx, "SELECT 1 FROM campeonatos WHERE id = $1 FOR UPDATE", [p.id]));
        // A inscrição trava a CATEGORIA (não o campeonato): travar só o
        // campeonato não enfileiraria uma inscrição em andamento.
        await travarCategorias(tx, "campeonato_id = $1", [p.id]);
        const vivas = await one(
          tx,
          `SELECT count(*)::int AS n FROM inscricoes_campeonato i
             JOIN categorias_campeonato k ON k.id = i.categoria_id
            WHERE k.campeonato_id = $1 AND i.status <> 'cancelada'`,
          [p.id],
        );
        if (vivas.n)
          fail(
            409,
            "CAMPEONATO_COM_INSCRITOS",
            `Há ${vivas.n} inscrição(ões) ativa(s). Cancele-as antes de apagar o campeonato.`,
          );
        await tx.query(
          `DELETE FROM inscricoes_campeonato i USING categorias_campeonato k
            WHERE k.id = i.categoria_id AND k.campeonato_id = $1`,
          [p.id],
        );
        await tx.query("DELETE FROM campeonatos WHERE id = $1", [p.id]);
      });
      return reply.code(204).send();
    },
  );

  // ---- Categorias ----
  route(
    app,
    ctx,
    "POST",
    "/campeonatos/:id/categorias",
    { role: STAFF, params, body: categoriaCampos },
    async (_r, reply, b, _q, p) => {
      const c = found(await one(db, "SELECT modalidade FROM campeonatos WHERE id = $1", [p.id]));
      validarCategoria(b, c.modalidade);
      return reply.code(201).send(await inserirCategoria(db, p.id, b));
    },
  );

  route(
    app,
    ctx,
    "PATCH",
    "/campeonatos/:id/categorias/:categoria_id",
    {
      role: STAFF,
      params: catParams,
      body: categoriaEdicao,
    },
    async (_r, _s, b, _q, p) =>
      db.transaction(async (tx) => {
        if (!(await travarCategorias(tx, "id = $1 AND campeonato_id = $2", [p.categoria_id, p.id])))
          fail(404, "NAO_ENCONTRADO", "Registro não encontrado.");
        // contagem DEPOIS do lock, em comando separado (ver travarCategorias)
        const atual = found(
          await one(
            tx,
            `SELECT k.*, c.modalidade, ${INSCRITOS} AS inscritos
               FROM categorias_campeonato k JOIN campeonatos c ON c.id = k.campeonato_id
              WHERE k.id = $1`,
            [p.categoria_id],
          ),
        );
        const final = { ...atual, ...b };
        validarCategoria(final, atual.modalidade);
        if (final.vagas != null && final.vagas < atual.inscritos)
          fail(
            409,
            "VAGAS_ABAIXO_DOS_INSCRITOS",
            `A categoria já tem ${atual.inscritos} inscrito(s); as vagas não podem ficar abaixo disso.`,
          );
        const sets: string[] = [];
        const values: unknown[] = [p.categoria_id];
        for (const [k, v] of Object.entries(b)) {
          values.push(v);
          sets.push(`${k} = $${values.length}`);
        }
        return one(
          tx,
          `UPDATE categorias_campeonato SET ${sets.join(", ")} WHERE id = $1 RETURNING *`,
          values,
        );
      }),
  );

  route(
    app,
    ctx,
    "DELETE",
    "/campeonatos/:id/categorias/:categoria_id",
    { role: STAFF, params: catParams },
    async (_r, reply, _b, _q, p) => {
      await db.transaction(async (tx) => {
        if (!(await travarCategorias(tx, "id = $1 AND campeonato_id = $2", [p.categoria_id, p.id])))
          fail(404, "NAO_ENCONTRADO", "Registro não encontrado.");
        // contagem DEPOIS do lock, em comando separado (ver travarCategorias)
        const k = await one(
          tx,
          `SELECT k.id, ${INSCRITOS} AS inscritos FROM categorias_campeonato k WHERE k.id = $1`,
          [p.categoria_id],
        );
        if (k.inscritos)
          fail(
            409,
            "CATEGORIA_COM_INSCRITOS",
            `Há ${k.inscritos} inscrição(ões) ativa(s) nesta categoria. Cancele-as antes de apagar.`,
          );
        await tx.query("DELETE FROM inscricoes_campeonato WHERE categoria_id = $1", [k.id]);
        await tx.query("DELETE FROM categorias_campeonato WHERE id = $1", [k.id]);
      });
      return reply.code(204).send();
    },
  );

  // ---- Inscrições ----
  route(
    app,
    ctx,
    "POST",
    "/campeonatos/inscricoes",
    { role: "aluno", body: z.strictObject({ categoria_id: uuid }) },
    async (r, reply, b) => {
      const aluno = await perfilAluno(db, r.account.id);
      if (aluno.status === "inativo")
        fail(403, "ALUNO_INATIVO", "Matrícula inativa: fale com a academia para se inscrever.");
      const inscricao = await db.transaction(async (tx) => {
        // 1º trava a categoria (fila única por categoria); 2º lê vagas,
        // inscritos, prazo e elegibilidade num comando NOVO, que já enxerga a
        // inscrição de quem estava na frente. Juntar os dois no mesmo SELECT
        // ... FOR UPDATE estouraria as vagas (ver travarCategorias).
        const travada = await travarCategorias(tx, "id = $1", [b.categoria_id]);
        const k =
          travada &&
          (await one(
            tx,
            `SELECT k.id, k.vagas, ${INSCRITOS} AS inscritos,
                    fn_hoje_sp() <= coalesce(c.data_limite_inscricao, c.data_evento - 1) AS aberta,
                    (${elegivel(2)}) AS elegivel
               FROM categorias_campeonato k JOIN campeonatos c ON c.id = k.campeonato_id
              WHERE k.id = $1`,
            [b.categoria_id, ...aluno.params],
          ));
        // Categoria alheia responde como inexistente: não revela o que o aluno não pode ver.
        if (!k || !k.elegivel)
          fail(404, "CATEGORIA_INDISPONIVEL", "Categoria não encontrada para o seu perfil.");
        if (!k.aberta)
          fail(409, "INSCRICOES_ENCERRADAS", "As inscrições deste campeonato encerraram.");
        // Antes das vagas: quem já está inscrito ouve "já inscrito", não "lotada".
        // (O índice uq_inscricao_viva continua sendo a garantia final.)
        const ja = await one(
          tx,
          `SELECT 1 FROM inscricoes_campeonato
            WHERE categoria_id = $1 AND user_id = $2 AND status <> 'cancelada'`,
          [k.id, r.account.id],
        );
        if (ja) fail(409, "JA_INSCRITO", "Você já está inscrito nesta categoria.");
        if (k.vagas != null && k.inscritos >= k.vagas)
          fail(409, "CATEGORIA_LOTADA", "As vagas desta categoria acabaram.");
        return one(
          tx,
          `INSERT INTO inscricoes_campeonato (categoria_id, user_id) VALUES ($1, $2) RETURNING *`,
          [k.id, r.account.id],
        );
      });
      return reply.code(201).send(inscricao);
    },
  );

  route(
    app,
    ctx,
    "PATCH",
    "/campeonatos/inscricoes/:id",
    {
      params,
      body: z
        .strictObject({
          status: z.enum(["pendente", "confirmada", "cancelada"]).optional(),
          pago: z.boolean().optional(),
        })
        .refine((v) => Object.keys(v).length > 0, "Nada para alterar."),
    },
    async (r, _s, b, _q, p) =>
      db.transaction(async (tx) => {
        const i = await one(
          tx,
          `SELECT i.*, c.data_evento < fn_hoje_sp() AS passou
             FROM inscricoes_campeonato i
             JOIN categorias_campeonato k ON k.id = i.categoria_id
             JOIN campeonatos c ON c.id = k.campeonato_id
            WHERE i.id = $1 FOR UPDATE OF i`,
          [p.id],
        );
        const equipe = ehEquipe(r);
        // Aluno só enxerga a própria inscrição; a dos outros "não existe".
        if (!i || (!equipe && i.user_id !== r.account.id))
          fail(404, "NAO_ENCONTRADO", "Registro não encontrado.");
        if (!equipe) {
          if (b.status !== "cancelada" || b.pago !== undefined)
            fail(403, "SEM_PERMISSAO", "O aluno só pode cancelar a própria inscrição.");
          if (i.passou) fail(409, "CAMPEONATO_ENCERRADO", "O campeonato já aconteceu.");
        }
        if (i.status === "cancelada")
          fail(409, "INSCRICAO_CANCELADA", "Inscrição cancelada. Faça uma nova inscrição.");
        return one(
          tx,
          `UPDATE inscricoes_campeonato SET status = coalesce($2, status), pago = coalesce($3, pago)
            WHERE id = $1 RETURNING *`,
          [p.id, b.status ?? null, b.pago ?? null],
        );
      }),
  );
}
