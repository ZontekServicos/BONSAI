// CLI: `pnpm db:migrate` / pre-deploy do Railway. Aplica as migrações e sai.
import { migrate } from "./migrator.js";

await migrate();
