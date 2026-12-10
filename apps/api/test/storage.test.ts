// Assinatura SigV4 das URLs de vídeo do Databook (sem banco).
import { describe, it, expect } from "vitest";
import { presign, criarArmazenamento } from "../src/storage.js";
import { readConfig } from "../src/config.js";

describe("presigned URLs (AWS SigV4)", () => {
  it("matches the official example of the AWS documentation", () => {
    // docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    const url = presign({
      method: "GET",
      url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      expires: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt" +
        "?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
        "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("binds the upload to the declared type and size", () => {
    const base = {
      DATABASE_URL: "postgres://localhost/x",
      JWT_ACCESS_SECRET: "a".repeat(40),
      JWT_QR_SECRET: "q".repeat(40),
      CORS_ORIGIN: "http://localhost:8443",
    };
    expect(criarArmazenamento(readConfig(base))).toBeNull();
    const s = criarArmazenamento(
      readConfig({
        ...base,
        S3_ENDPOINT: "https://conta.r2.cloudflarestorage.com",
        S3_BUCKET: "bonsai-midias",
        S3_ACCESS_KEY_ID: "chave",
        S3_SECRET_ACCESS_KEY: "segredo",
      }),
    )!;
    expect(s.origem).toBe("https://conta.r2.cloudflarestorage.com");
    const envio = new URL(s.urlEnvio("midias/abc.mp4", "video/mp4", 1234));
    expect(envio.pathname).toBe("/bonsai-midias/midias/abc.mp4");
    expect(envio.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    expect(envio.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(envio.searchParams.get("X-Amz-Credential")).toMatch(
      /^chave\/\d{8}\/auto\/s3\/aws4_request$/,
    );
    // outro tamanho ⇒ outra assinatura (o bucket recusa o arquivo trocado)
    expect(s.urlEnvio("midias/abc.mp4", "video/mp4", 1235)).not.toBe(envio.toString());
    const leitura = new URL(s.urlLeitura("midias/abc.mp4"));
    expect(leitura.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
    expect(leitura.searchParams.get("X-Amz-Expires")).toBe("3600");
  });

  it("requires the whole storage configuration or none of it", () => {
    expect(() =>
      readConfig({
        DATABASE_URL: "postgres://localhost/x",
        JWT_ACCESS_SECRET: "a".repeat(40),
        JWT_QR_SECRET: "q".repeat(40),
        CORS_ORIGIN: "http://localhost:8443",
        S3_BUCKET: "so-o-bucket",
      }),
    ).toThrow(/S3_/);
  });
});
