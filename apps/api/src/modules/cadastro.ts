import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { one, userColumns, type DB } from "../db.js";
import {
  route,
  text,
  uuid,
  page,
  paginate,
  fail,
  found,
  selfOrAdmin,
  STAFF,
  type Context,
} from "../http.js";
import { hashPassword } from "../auth.js";
import { aluno } from "./alunos.js";
import {
  cadastroAlunoSchema,
  colunasGraduacao,
  type CadastroAluno,
} from "../../../../src/lib/cadastro.js";

/** Ficha completa do aluno. Inclui dados sensíveis: só gestor ou o próprio aluno. */
export async function ficha(db: DB, id: string) {
  const base = await aluno(db, id);
  const row = await one(
    db,
    `SELECT p.genero, p.rg, p.cpf, p.data_nascimento, p.endereco, p.bairro, p.cidade, p.cep,
            p.whatsapp, p.professor_responsavel,
            date_part('year', age(fn_hoje_sp(), p.data_nascimento))::int AS idade,
            (p.data_nascimento > (fn_hoje_sp() - interval '18 years')::date) AS menor_de_idade,
            CASE WHEN p.contato_emergencia_nome IS NULL THEN NULL ELSE json_build_object(
              'nome', p.contato_emergencia_nome, 'parentesco', p.contato_emergencia_parentesco,
              'telefone', p.contato_emergencia_telefone,
              'telefone2', p.contato_emergencia_telefone2) END AS contato_emergencia,
            p.termos_aceitos, p.termos_aceitos_em, p.termos_versao,
            p.autoriza_uso_imagem, p.autoriza_grupo_whatsapp, p.ficha_pendente,
            CASE WHEN r.id IS NULL THEN NULL ELSE json_build_object(
              'id', r.id, 'nome', r.nome, 'parentesco', r.parentesco, 'whatsapp', r.whatsapp,
              'telefone_emergencia', r.telefone_emergencia, 'email', r.email) END AS responsavel,
            CASE WHEN s.user_id IS NULL THEN NULL ELSE json_build_object(
              'tipo_sanguineo', s.tipo_sanguineo, 'condicoes_medicas', s.condicoes_medicas,
              'lesoes_cronicas', s.lesoes_cronicas, 'medicacao_continua', s.medicacao_continua,
              'artes_marciais_anteriores', s.artes_marciais_anteriores,
              'atualizado_por', s.atualizado_por, 'created_at', s.created_at,
              'updated_at', s.updated_at) END AS saude,
            json_build_object('whatsapp', c.whatsapp, 'origem', c.origem) AS contato_principal
       FROM aluno_profile p
       LEFT JOIN responsaveis r ON r.id = p.responsavel_id
       LEFT JOIN historico_saude s ON s.user_id = p.user_id
       JOIN vw_contato_aluno c ON c.user_id = p.user_id
      WHERE p.user_id = $1`,
    [id],
  );
  return { ...base, ficha: row };
}

/**
 * Recorte da ficha para o Card de Emergência (equipe toda, inclusive professor):
 * só o necessário numa crise e na ficha do hospital. Fica de fora o restante
 * dos dados administrativos (termos, autorizações, e-mails, WhatsApp do aluno,
 * gênero, situação financeira, histórico de artes marciais).
 */
export async function emergencia(db: DB, id: string) {
  return found(
    await one(
      db,
      `SELECT u.id, u.nome, p.data_nascimento,
              date_part('year', age(fn_hoje_sp(), p.data_nascimento))::int AS idade,
              (p.data_nascimento > (fn_hoje_sp() - interval '18 years')::date) AS menor_de_idade,
              p.ficha_pendente, p.cpf, p.rg, p.endereco, p.bairro, p.cidade, p.cep,
              CASE WHEN p.contato_emergencia_nome IS NULL THEN NULL ELSE json_build_object(
                'nome', p.contato_emergencia_nome, 'parentesco', p.contato_emergencia_parentesco,
                'telefone', p.contato_emergencia_telefone,
                'telefone2', p.contato_emergencia_telefone2) END AS contato_emergencia,
              CASE WHEN r.id IS NULL THEN NULL ELSE json_build_object(
                'nome', r.nome, 'parentesco', r.parentesco, 'whatsapp', r.whatsapp,
                'telefone_emergencia', r.telefone_emergencia) END AS responsavel,
              CASE WHEN s.user_id IS NULL THEN NULL ELSE json_build_object(
                'tipo_sanguineo', s.tipo_sanguineo, 'condicoes_medicas', s.condicoes_medicas,
                'lesoes_cronicas', s.lesoes_cronicas,
                'medicacao_continua', s.medicacao_continua) END AS saude
         FROM users u
         JOIN aluno_profile p ON p.user_id = u.id
         LEFT JOIN responsaveis r ON r.id = p.responsavel_id
         LEFT JOIN historico_saude s ON s.user_id = u.id
        WHERE u.id = $1 AND u.role = 'aluno'`,
      [id],
    ),
  );
}

/** Dados já validados de um cadastro completo (equipe ou convite). */
export type DadosCadastro = Omit<CadastroAluno, "acesso" | "responsavel"> & {
  acesso: { nome: string; email: string };
  responsavel?: CadastroAluno["responsavel"];
};

/**
 * Grava responsável → aluno → saúde. Deve rodar DENTRO de uma transação:
 * se qualquer passo falhar, o ROLLBACK desfaz tudo (inclusive o responsável).
 * `autorSaude`: quem registrou a anamnese (null = o próprio aluno, via convite).
 */
export async function inserirAluno(
  tx: DB,
  b: DadosCadastro,
  passwordHash: string,
  autorSaude: string | null,
): Promise<string> {
  const { acesso, treino: t, pessoal: a, contato_emergencia: e, saude: s } = b;
  const { responsavel, termos } = b;
  // Jiu-Jitsu → faixa/grau; demais → nível (regra já validada no Zod).
  const g = colunasGraduacao(t);
  // 1. Responsável (novo ou existente).
  let responsavelId: string | null = null;
  if (responsavel && "id" in responsavel) {
    const existing = await one(tx, "SELECT id FROM responsaveis WHERE id=$1 FOR SHARE", [
      responsavel.id,
    ]);
    if (!existing) fail(422, "RESPONSAVEL_NAO_ENCONTRADO", "Responsável informado não existe.");
    responsavelId = existing.id;
  } else if (responsavel) {
    responsavelId = (
      await one(
        tx,
        `INSERT INTO responsaveis(nome,parentesco,whatsapp,telefone_emergencia,email)
         VALUES($1,$2,$3,$4,$5) RETURNING id`,
        [
          responsavel.nome,
          responsavel.parentesco,
          responsavel.whatsapp,
          responsavel.telefone_emergencia,
          responsavel.email,
        ],
      )
    ).id;
  }
  // 2. Conta + perfil do aluno vinculado ao responsável.
  const user = await one(
    tx,
    `INSERT INTO users(nome,email,password_hash,role) VALUES($1,$2,$3,'aluno') RETURNING id`,
    [acesso.nome, acesso.email, passwordHash],
  );
  await tx.query(
    `INSERT INTO aluno_profile(
       user_id, modalidade, faixa, graduacao_nivel, data_matricula,
       genero, rg, cpf, data_nascimento, endereco, bairro, cidade, cep, whatsapp,
       professor_responsavel, responsavel_id, termos_aceitos, termos_aceitos_em, termos_versao,
       contato_emergencia_nome, contato_emergencia_parentesco, contato_emergencia_telefone,
       contato_emergencia_telefone2, autoriza_uso_imagem, autoriza_grupo_whatsapp, nivel)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,true,now(),$17,
       $18,$19,$20,$21,$22,$23,$24)`,
    [
      user.id,
      t.modalidade,
      g.faixa,
      g.graduacao_nivel,
      t.data_matricula,
      a.genero,
      a.rg,
      a.cpf,
      a.data_nascimento,
      a.endereco,
      a.bairro,
      a.cidade,
      a.cep,
      a.whatsapp,
      t.professor_responsavel,
      responsavelId,
      termos.versao,
      e.nome,
      e.parentesco,
      e.telefone,
      e.telefone2,
      termos.autoriza_uso_imagem,
      termos.autoriza_grupo_whatsapp,
      g.nivel,
    ],
  );
  // 3. Histórico de saúde (1:1).
  await tx.query(
    `INSERT INTO historico_saude(user_id,tipo_sanguineo,condicoes_medicas,lesoes_cronicas,
       medicacao_continua,artes_marciais_anteriores,atualizado_por)
     VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [
      user.id,
      s.tipo_sanguineo,
      s.condicoes_medicas,
      s.lesoes_cronicas,
      s.medicacao_continua,
      s.artes_marciais_anteriores,
      autorSaude ?? user.id,
    ],
  );
  return user.id;
}

export function cadastroRoutes(app: FastifyInstance, ctx: Context) {
  const { db } = ctx;
  const params = z.strictObject({ id: uuid });

  // -------------------------------------------------------------------------
  // POST /alunos/cadastro — espelha a ficha em papel do professor.
  // Payload: acesso → treino → pessoal → responsável (se menor) →
  // contato_emergencia → saude → termos. Grava responsável → aluno → saúde
  // numa única transação: tudo ou nada.
  // -------------------------------------------------------------------------
  route(
    app,
    ctx,
    "POST",
    "/alunos/cadastro",
    { role: STAFF, body: cadastroAlunoSchema },
    async (r, reply, b) => {
      // Argon2 fora da transação: não segura conexão/locks durante o hash.
      const password = await hashPassword(b.acesso.senha_inicial);
      const result = await db.transaction(async (tx) => {
        const id = await inserirAluno(tx, b, password, r.account.id);
        return ficha(tx, id);
      });
      return reply.code(201).send(result);
    },
  );

  // Ficha completa (dados administrativos e sensíveis): só gestor ou o próprio aluno.
  route(app, ctx, "GET", "/alunos/:id/ficha", { params }, async (r, _s, _b, _q, p) => {
    selfOrAdmin(r, p.id);
    return ficha(db, p.id);
  });
  // Card de Emergência: recorte mínimo, para a equipe (gestor e professor).
  route(app, ctx, "GET", "/alunos/:id/emergencia", { role: STAFF, params }, (_r, _s, _b, _q, p) =>
    emergencia(db, p.id),
  );

  // Busca de responsáveis para vincular irmãos ao mesmo responsável.
  route(
    app,
    ctx,
    "GET",
    "/responsaveis",
    { role: STAFF, query: z.strictObject({ ...page, q: text().optional() }) },
    (_r, _s, _b, q) =>
      paginate(
        db,
        `SELECT r.id, r.nome, r.parentesco, r.whatsapp, r.telefone_emergencia, r.email,
                (SELECT count(*)::int FROM aluno_profile p WHERE p.responsavel_id = r.id) AS alunos
           FROM responsaveis r
          WHERE ($1::text IS NULL OR r.nome ILIKE '%'||$1||'%'
                 OR (regexp_replace($1,'\\D','','g') <> ''
                     AND r.whatsapp LIKE '%'||regexp_replace($1,'\\D','','g')||'%'))
          ORDER BY r.nome, r.id`,
        [q.q ?? null],
        { page: q.page, page_size: q.page_size },
      ),
  );

  // -------------------------------------------------------------------------
  // Equipe: contas de professor (somente admin).
  // -------------------------------------------------------------------------
  route(
    app,
    ctx,
    "GET",
    "/professores",
    { role: "admin" },
    async () =>
      (
        await db.query(
          `SELECT ${userColumns} FROM users WHERE role='professor' ORDER BY status, nome, id`,
        )
      ).rows,
  );
  route(
    app,
    ctx,
    "POST",
    "/professores",
    {
      role: "admin",
      body: z.strictObject({
        nome: text().min(2),
        email: z.email().max(254),
        senha_inicial: z.string().min(12).max(128),
      }),
    },
    async (_r, reply, b) => {
      const password = await hashPassword(b.senha_inicial);
      const row = await one(
        db,
        `INSERT INTO users(nome,email,password_hash,role) VALUES($1,$2,$3,'professor')
         RETURNING ${userColumns}`,
        [b.nome, b.email, password],
      );
      return reply.code(201).send(row);
    },
  );
  route(
    app,
    ctx,
    "PATCH",
    "/professores/:id/status",
    { role: "admin", params, body: z.strictObject({ status: z.enum(["ativo", "inativo"]) }) },
    async (_r, _s, b, _q, p) =>
      db.transaction(async (tx) => {
        const row = found(
          await one(
            tx,
            `UPDATE users SET status=$2 WHERE id=$1 AND role='professor' RETURNING ${userColumns}`,
            [p.id, b.status],
          ),
        );
        if (b.status === "inativo")
          await tx.query(
            "UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
            [p.id],
          );
        return row;
      }),
  );
}
