-- =====================================================================
-- 0011 — Lembretes automáticos de mensalidade ("Lembrete de Continuidade")
--
-- Registro de cada lembrete enviado pelo job diário (apps/api/src/jobs/lembretes.ts)
-- via API de WhatsApp. Serve a três regras:
--   * no máximo UM lembrete de cada tipo por mensalidade (UNIQUE);
--   * nunca dois dias seguidos para o mesmo número ("filtro de empatia",
--     consultado por destinatario + dia_envio);
--   * no máximo uma vez: a linha é gravada ANTES da chamada à API. Se o
--     processo cair no meio, a linha fica em 'enviando' e não é reenviada
--     (melhor perder um lembrete do que mandar dois). Só 'falhou' (erro
--     confirmado da API) volta a ser tentado, até 3 vezes.
-- =====================================================================

CREATE TYPE lembrete_tipo   AS ENUM ('vencimento', 'apos_3_dias');
CREATE TYPE lembrete_status AS ENUM ('enviando', 'enviado', 'falhou');

CREATE TABLE lembretes_cobranca (
  id            uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id    uuid            NOT NULL REFERENCES financeiro (payment_id) ON DELETE CASCADE,
  tipo          lembrete_tipo   NOT NULL,
  -- Número que recebeu (E.164 sem "+"): o filtro de empatia é por número,
  -- porque um responsável pode receber pelos filhos.
  destinatario  varchar(15)     NOT NULL,
  -- Dia (America/Sao_Paulo) da execução que enviou.
  dia_envio     date            NOT NULL,
  status        lembrete_status NOT NULL DEFAULT 'enviando',
  tentativas    smallint        NOT NULL DEFAULT 1,
  erro          varchar(500),
  created_at    timestamptz     NOT NULL DEFAULT now(),
  updated_at    timestamptz     NOT NULL DEFAULT now(),

  CONSTRAINT uq_lembrete_payment_tipo UNIQUE (payment_id, tipo),
  CONSTRAINT ck_lembrete_destinatario CHECK (destinatario ~ '^[1-9]\d{9,14}$'),
  CONSTRAINT ck_lembrete_tentativas CHECK (tentativas BETWEEN 1 AND 3),
  CONSTRAINT ck_lembrete_erro CHECK ((status = 'falhou') = (erro IS NOT NULL))
);

CREATE INDEX ix_lembrete_destinatario_dia ON lembretes_cobranca (destinatario, dia_envio);

CREATE TRIGGER trg_lembretes_cobranca_updated_at
  BEFORE UPDATE ON lembretes_cobranca
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
