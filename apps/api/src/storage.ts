/**
 * Armazenamento de vídeos do Databook num bucket compatível com S3
 * (Cloudflare R2, AWS S3, MinIO…), por URLs pré-assinadas (AWS SigV4).
 *
 * O vídeo nunca passa pela API: o navegador envia direto ao bucket com uma URL
 * de PUT válida por poucos minutos, presa ao Content-Type e ao tamanho
 * declarados (cabeçalhos assinados: o bucket recusa outro arquivo). A API só
 * confirma (HEAD) e depois entrega URLs de leitura de curta duração.
 *
 * Sem dependência do SDK da AWS: só a assinatura de query string (SigV4),
 * coberta por teste com o vetor oficial da documentação da AWS.
 */
import { createHash, createHmac } from "node:crypto";
import type { Config } from "./config.js";

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key: Buffer | string, s: string) =>
  createHmac("sha256", key).update(s, "utf8").digest();

/** Codificação RFC 3986 exigida pelo SigV4 (encodeURIComponent deixa !'()* passar). */
const rfc3986 = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** 20130524T000000Z */
const amzDate = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

export type Assinatura = {
  method: "GET" | "PUT" | "HEAD" | "DELETE";
  /** URL completa do objeto (host + caminho já codificado). */
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Segundos de validade (máx. 7 dias). */
  expires: number;
  /** Cabeçalhos que o cliente É OBRIGADO a enviar com estes valores. */
  headers?: Record<string, string>;
  now?: Date;
};

/** URL pré-assinada (SigV4, "UNSIGNED-PAYLOAD"). */
export function presign(a: Assinatura): string {
  const quando = a.now ?? new Date();
  const data = amzDate(quando);
  const dia = data.slice(0, 8);
  const escopo = `${dia}/${a.region}/s3/aws4_request`;
  const headers: Record<string, string> = { host: a.url.host };
  for (const [k, v] of Object.entries(a.headers ?? {})) headers[k.toLowerCase()] = String(v).trim();
  const nomes = Object.keys(headers).sort();
  const assinados = nomes.join(";");

  const query: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${a.accessKeyId}/${escopo}`],
    ["X-Amz-Date", data],
    ["X-Amz-Expires", String(a.expires)],
    ["X-Amz-SignedHeaders", assinados],
  ];
  const canonicalQuery = query
    .map(([k, v]) => [rfc3986(k), rfc3986(v)] as const)
    .sort(([a1], [b1]) => (a1 < b1 ? -1 : a1 > b1 ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonicalHeaders = nomes.map((n) => `${n}:${headers[n]}\n`).join("");
  const canonicalRequest = [
    a.method,
    a.url.pathname,
    canonicalQuery,
    canonicalHeaders,
    assinados,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", data, escopo, sha256(canonicalRequest)].join("\n");
  const chave = hmac(
    hmac(hmac(hmac(`AWS4${a.secretAccessKey}`, dia), a.region), "s3"),
    "aws4_request",
  );
  const assinatura = createHmac("sha256", chave).update(stringToSign, "utf8").digest("hex");
  return `${a.url.origin}${a.url.pathname}?${canonicalQuery}&X-Amz-Signature=${assinatura}`;
}

export type Armazenamento = {
  /** Origem do bucket (para a CSP do navegador: connect-src e media-src). */
  origem: string;
  urlEnvio(chave: string, mime: string, tamanho: number): string;
  urlLeitura(chave: string): string;
  /** Tamanho e tipo do objeto enviado, ou null se ele não existe. */
  consultar(chave: string): Promise<{ tamanho: number; mime: string } | null>;
  remover(chave: string): Promise<void>;
};

/** Validade das URLs: envio curto (o upload começa logo), leitura de 1 h. */
export const VALIDADE_ENVIO_S = 15 * 60;
export const VALIDADE_LEITURA_S = 60 * 60;

export function criarArmazenamento(config: Config): Armazenamento | null {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION } = config;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
  const base = new URL(S3_ENDPOINT);
  // Endereçamento por caminho (https://endpoint/bucket/chave): funciona no R2,
  // no MinIO e no S3, sem DNS por bucket.
  const urlDe = (chave: string) =>
    new URL(
      `${base.pathname.replace(/\/+$/, "")}/${rfc3986(S3_BUCKET)}/${chave.split("/").map(rfc3986).join("/")}`,
      base.origin,
    );
  const assinar = (
    method: Assinatura["method"],
    chave: string,
    expires: number,
    headers?: Record<string, string>,
  ) =>
    presign({
      method,
      url: urlDe(chave),
      region: S3_REGION,
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
      expires,
      headers,
    });
  const tempoLimite = () => AbortSignal.timeout(10_000);
  return {
    origem: base.origin,
    urlEnvio: (chave, mime, tamanho) =>
      assinar("PUT", chave, VALIDADE_ENVIO_S, {
        "content-type": mime,
        "content-length": String(tamanho),
      }),
    urlLeitura: (chave) => assinar("GET", chave, VALIDADE_LEITURA_S),
    async consultar(chave) {
      const r = await fetch(assinar("HEAD", chave, 60), { method: "HEAD", signal: tempoLimite() });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`Armazenamento respondeu ${r.status} ao consultar o vídeo`);
      return {
        tamanho: Number(r.headers.get("content-length") ?? 0),
        mime: (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
      };
    },
    async remover(chave) {
      const r = await fetch(assinar("DELETE", chave, 60), {
        method: "DELETE",
        signal: tempoLimite(),
      });
      if (!r.ok && r.status !== 404)
        throw new Error(`Armazenamento respondeu ${r.status} ao apagar o vídeo`);
    },
  };
}
