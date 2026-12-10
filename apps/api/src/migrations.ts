import type { DB } from "./db.js";

/**
 * Migrações na ordem de aplicação. Fonte única: o migrador (migrate.ts) aplica
 * esta lista e o /health confere se o banco tem todas.
 *
 * Fica fora de migrate.ts porque aquele arquivo roda a migração ao ser
 * importado (é o script `pnpm db:migrate` / preDeploy do Railway).
 */
export const MIGRACOES = [
  "schema.sql",
  "migrations/0002_runtime.sql",
  "migrations/0003_search.sql",
  "migrations/0004_papeis_modalidades.sql",
  "migrations/0005_cadastro_aluno.sql",
  "migrations/0006_ajustes_ficha_professor.sql",
  "migrations/0007_convites.sql",
  "migrations/0008_perfil_aluno.sql",
  "migrations/0009_loja_catalogo.sql",
  "migrations/0010_turmas.sql",
  "migrations/0011_lembretes_cobranca.sql",
  "migrations/0012_campeonatos.sql",
  "migrations/0013_databook.sql",
] as const;

/**
 * Migrações que o código espera e o banco ainda não aplicou. Sem a tabela
 * schema_migrations (banco nunca migrado pelo migrate.ts), todas estão pendentes.
 */
export async function migracoesPendentes(db: DB): Promise<string[]> {
  try {
    const feitas = new Set(
      (await db.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name as string),
    );
    return MIGRACOES.filter((m) => !feitas.has(m));
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return [...MIGRACOES];
    throw e;
  }
}
