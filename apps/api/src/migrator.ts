import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import pg from "pg";
import { MIGRACOES } from "./migrations.js";

/**
 * Aplica as migrações pendentes de MIGRACOES, em ordem, cada uma na sua transação.
 * Seguro com várias réplicas subindo juntas: o advisory lock serializa e a
 * segunda encontra tudo aplicado. Usado pelo CLI (migrate.ts, pre-deploy) e
 * pelo próprio servidor ao iniciar (MIGRATE_ON_START).
 * A single connection holds the migration lock across every migration.
 */
export async function migrate(connectionString = process.env.DATABASE_URL): Promise<string[]> {
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const client = new pg.Client({ connectionString });
  await client.connect();
  const aplicadas: string[] = [];
  try {
    await client.query("SELECT pg_advisory_lock(72106401)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const name of MIGRACOES) {
      const raw = await readFile(resolve("database", name), "utf8");
      const checksum = createHash("sha256").update(raw.replace(/\r\n/g, "\n")).digest("hex");
      const exists = (
        await client.query("SELECT checksum FROM schema_migrations WHERE name=$1", [name])
      ).rows[0];
      if (exists) {
        if (exists.checksum !== checksum) throw new Error(`Migration changed: ${name}`);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(raw.replace(/^BEGIN;\s*$/m, "").replace(/^COMMIT;\s*$/m, ""));
        await client.query("INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)", [
          name,
          checksum,
        ]);
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
      aplicadas.push(name);
      console.info(`Applied ${name}`);
    }
  } finally {
    await client.end();
  }
  return aplicadas;
}
