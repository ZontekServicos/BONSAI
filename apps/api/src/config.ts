import { z } from "zod";

const envSchema = z
  .object({
    DATABASE_URL: z.string().url(),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_QR_SECRET: z.string().min(32),
    CORS_ORIGIN: z.string().url(),
    COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("strict"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PG_POOL_MAX: z.coerce.number().int().min(2).max(50).default(10),
    DIAS_CARENCIA: z.coerce.number().int().min(0).max(90).default(5),
    SERVE_WEB: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    /**
     * Aplica as migrações pendentes antes de o servidor subir. Ligado por padrão:
     * o deploy não depende do pre-deploy do Railway estar configurado.
     */
    MIGRATE_ON_START: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    BILLING_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    BILLING_AMOUNT: z
      .string()
      .regex(/^\d{1,8}\.\d{2}$/)
      .default("150.00"),
    BILLING_DUE_DAY: z.coerce.number().int().min(1).max(31).default(10),
    /** WhatsApp da loja da academia: só dígitos, com DDI (ex.: 5511999990000). */
    WHATSAPP_LOJA: z
      .string()
      .transform((v) => v.replace(/\D/g, ""))
      .pipe(z.string().regex(/^[1-9]\d{9,14}$/, "WHATSAPP_LOJA: use DDI + DDD + número"))
      .optional(),
    /**
     * Chave Pix da academia, enviada nas mensagens de cobrança (CPF, CNPJ,
     * e-mail, telefone ou chave aleatória). Sem ela, /notificacoes/cobrar → 503.
     */
    PIX_CHAVE: z
      .string()
      .trim()
      .min(1)
      .max(77, "PIX_CHAVE: no máximo 77 caracteres")
      .refine((v) => !/[\r\n]/.test(v), "PIX_CHAVE: uma linha só")
      .optional(),
    /**
     * Lembretes automáticos de mensalidade por WhatsApp (job lembretes.js).
     * Desligado por padrão: só envia com "true" e a Evolution API configurada.
     */
    LEMBRETES_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    /** Evolution API (v2): URL base, chave (header apikey) e nome da instância. */
    EVOLUTION_API_URL: z
      .string()
      .url()
      .transform((v) => v.replace(/\/+$/, ""))
      .optional(),
    EVOLUTION_API_KEY: z.string().trim().min(1).optional(),
    EVOLUTION_INSTANCE: z.string().trim().min(1).max(100).optional(),
  })
  .refine((v) => v.JWT_ACCESS_SECRET !== v.JWT_QR_SECRET, "JWT secrets must differ")
  .refine(
    (v) =>
      !v.LEMBRETES_ENABLED || (v.EVOLUTION_API_URL && v.EVOLUTION_API_KEY && v.EVOLUTION_INSTANCE),
    "LEMBRETES_ENABLED=true exige EVOLUTION_API_URL, EVOLUTION_API_KEY e EVOLUTION_INSTANCE",
  )
  .refine(
    (v) =>
      v.NODE_ENV !== "production" ||
      !v.EVOLUTION_API_URL ||
      v.EVOLUTION_API_URL.startsWith("https://") ||
      // rede privada do Railway (não sai para a internet)
      new URL(v.EVOLUTION_API_URL).hostname.endsWith(".railway.internal"),
    "EVOLUTION_API_URL precisa de HTTPS em produção (a chave vai no header), exceto na rede privada *.railway.internal",
  )
  .refine(
    (v) =>
      v.NODE_ENV !== "production" ||
      (v.CORS_ORIGIN.startsWith("https://") &&
        !v.JWT_ACCESS_SECRET.startsWith("replace-") &&
        !v.JWT_QR_SECRET.startsWith("replace-")),
    "Production requires HTTPS and random secrets",
  )
  .refine(
    (v) => !v.BILLING_ENABLED || Number(v.BILLING_AMOUNT) > 0,
    "Billing amount must be positive",
  )
  .refine(
    (v) => v.COOKIE_SAME_SITE !== "none" || v.NODE_ENV === "production",
    "SameSite=None requires production HTTPS",
  );
export type Config = z.infer<typeof envSchema>;
export function readConfig(env = process.env): Config {
  return envSchema.parse(env);
}
