/**
 * Cron dos lembretes de mensalidade (Railway: railway.lembretes.json, 09:00 BRT).
 *
 *   node apps/api/dist/jobs/lembretes.js             envia (exige LEMBRETES_ENABLED=true)
 *   node apps/api/dist/jobs/lembretes.js --simular   mostra o que seria enviado; não grava nem envia
 *
 * Trava de horário: só envia entre 08:00 e 20:59 (America/Sao_Paulo), mesmo se
 * o agendamento for configurado errado. Ninguém recebe cobrança de madrugada.
 * Os logs não trazem nome nem telefone completo (só contagens e número mascarado).
 */
import { readConfig } from "../config.js";
import { createDatabase } from "../db.js";
import { evolutionApi, lembretes } from "./lembretes-service.js";

const simular = process.argv.includes("--simular");
const config = readConfig();
const horaSP = Number(
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "numeric",
    hourCycle: "h23",
  }).format(new Date()),
);

if (!simular && !config.LEMBRETES_ENABLED) {
  console.info(JSON.stringify({ skipped: true, motivo: "LEMBRETES_ENABLED=false" }));
} else if (!simular && (horaSP < 8 || horaSP > 20)) {
  console.info(JSON.stringify({ skipped: true, motivo: `fora do horário (${horaSP}h em SP)` }));
} else {
  const db = createDatabase(config);
  try {
    const resumo = await lembretes(db, config, {
      simular,
      pausaMs: 2_000,
      enviar: simular
        ? async () => {
            throw new Error("simulação não envia");
          }
        : evolutionApi(config),
    });
    console.info(JSON.stringify(resumo, null, simular ? 2 : undefined));
    if (resumo.falharam) process.exitCode = 1;
  } finally {
    await db.close();
  }
}
