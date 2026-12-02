import { readConfig } from "./config.js";
import { createDatabase } from "./db.js";
import { buildApp } from "./app.js";
import { migracoesPendentes } from "./migrations.js";
import { migrate } from "./migrator.js";
const config = readConfig();
// Migra antes de abrir a porta (não depende do pre-deploy do Railway).
// Cada migração é atômica: se uma falhar, o banco fica na versão anterior
// íntegra. O servidor sobe mesmo assim, para não entrar em loop de restart
// e derrubar o site; o /health responde 503 com as pendentes, o que reprova
// o deploy quando o healthcheck está ativo (a versão anterior segue no ar).
if (config.MIGRATE_ON_START) {
  try {
    const aplicadas = await migrate(config.DATABASE_URL);
    console.info(JSON.stringify({ migracoes: "ok", aplicadas }));
  } catch (e) {
    console.error(JSON.stringify({ migracoes: "falhou", erro: (e as Error).message }));
  }
}
const db = createDatabase(config);
const app = await buildApp(config, db);
// Aviso alto e claro no log do deploy; o /health também responde 503.
const pendentes = await migracoesPendentes(db).catch(() => []);
if (pendentes.length)
  app.log.error(
    { pendentes },
    "Migrações pendentes: rode `pnpm db:migrate` (node apps/api/dist/migrate.js) antes de usar o sistema",
  );
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 10000);
  deadline.unref();
  try {
    await app.close();
    await db.close();
    clearTimeout(deadline);
  } catch {
    process.exitCode = 1;
  }
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
try {
  await app.listen({ host: "0.0.0.0", port: config.PORT });
} catch {
  await db.close();
  process.exitCode = 1;
}
