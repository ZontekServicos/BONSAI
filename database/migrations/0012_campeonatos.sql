-- =====================================================================
-- 0012 — Campeonatos, categorias e inscrições
--
--   campeonatos              evento: nome, data, local, regras, link, prazo
--   categorias_campeonato    quem pode disputar: faixa/nível, gênero,
--                            idade (no ano do evento), peso e vagas
--   inscricoes_campeonato    aluno ↔ categoria, com status e pagamento
--
-- Regras de elegibilidade (aplicadas pela API, ver modules/campeonatos.ts):
--   - modalidade do aluno = modalidade do campeonato;
--   - faixa (Jiu-Jitsu) comparada pela cor normalizada ("Faixa azul" = azul;
--     "Cinza e branca" = cinza); NULL na categoria = qualquer faixa/nível;
--   - idade no ano do evento (regra IBJJF/CBJJ): ano do evento − ano de
--     nascimento; NULL = sem limite;
--   - gênero: NULL na categoria = aberta a todos;
--   - peso é informativo (a pesagem é no dia do evento): não bloqueia.
--
-- Inscrição cancelada não conta vaga e não é apagada (histórico). Categoria ou
-- campeonato com inscrição viva não pode ser apagado (FK RESTRICT + API 409).
-- =====================================================================

CREATE TYPE inscricao_status AS ENUM ('pendente', 'confirmada', 'cancelada');
CREATE TYPE genero_categoria AS ENUM ('masculino', 'feminino');

CREATE TABLE campeonatos (
  id                      uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  nome                    varchar(120)  NOT NULL,
  modalidade              modalidade    NOT NULL DEFAULT 'jiu_jitsu',
  data_evento             date          NOT NULL,
  localizacao             varchar(200)  NOT NULL,
  regras                  text,
  -- inscrição oficial na federação/organizador (opcional)
  link_inscricao          varchar(500),
  -- último dia para se inscrever pelo app; NULL = até a véspera do evento
  data_limite_inscricao   date,
  criado_por              uuid          REFERENCES users (id) ON DELETE SET NULL,
  created_at              timestamptz   NOT NULL DEFAULT now(),
  updated_at              timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT ck_campeonato_nome   CHECK (length(btrim(nome)) >= 3),
  CONSTRAINT ck_campeonato_local  CHECK (length(btrim(localizacao)) >= 2),
  CONSTRAINT ck_campeonato_regras CHECK (regras IS NULL OR length(regras) <= 5000),
  CONSTRAINT ck_campeonato_link   CHECK (link_inscricao IS NULL OR link_inscricao ~ '^https?://'),
  CONSTRAINT ck_campeonato_prazo  CHECK (
    data_limite_inscricao IS NULL OR data_limite_inscricao <= data_evento)
);

CREATE INDEX ix_campeonatos_data ON campeonatos (data_evento);

CREATE TRIGGER trg_campeonatos_updated_at
  BEFORE UPDATE ON campeonatos
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE categorias_campeonato (
  id              uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  campeonato_id   uuid           NOT NULL REFERENCES campeonatos (id) ON DELETE CASCADE,
  nome            varchar(100)   NOT NULL,            -- ex.: "Adulto Masculino Azul Leve"
  -- Jiu-Jitsu: cor da faixa (código normalizado). Outras modalidades: nível.
  faixa           varchar(20),
  nivel           nivel_tecnico,
  genero          genero_categoria,
  idade_minima    smallint,
  idade_maxima    smallint,
  peso_minimo     numeric(5, 2),
  peso_maximo     numeric(5, 2),
  vagas           smallint,                           -- NULL = sem limite
  created_at      timestamptz    NOT NULL DEFAULT now(),
  updated_at      timestamptz    NOT NULL DEFAULT now(),

  CONSTRAINT ck_categoria_nome  CHECK (length(btrim(nome)) >= 2),
  CONSTRAINT ck_categoria_faixa CHECK (faixa IS NULL OR faixa IN (
    'branca', 'cinza', 'amarela', 'laranja', 'verde', 'azul', 'roxa', 'marrom', 'preta',
    'coral', 'vermelha')),
  CONSTRAINT ck_categoria_faixa_ou_nivel CHECK (faixa IS NULL OR nivel IS NULL),
  CONSTRAINT ck_categoria_idade CHECK (
    (idade_minima IS NULL OR idade_minima BETWEEN 0 AND 120)
    AND (idade_maxima IS NULL OR idade_maxima BETWEEN 0 AND 120)
    AND (idade_minima IS NULL OR idade_maxima IS NULL OR idade_minima <= idade_maxima)),
  CONSTRAINT ck_categoria_peso CHECK (
    (peso_minimo IS NULL OR peso_minimo BETWEEN 10 AND 300)
    AND (peso_maximo IS NULL OR peso_maximo BETWEEN 10 AND 300)
    AND (peso_minimo IS NULL OR peso_maximo IS NULL OR peso_minimo <= peso_maximo)),
  CONSTRAINT ck_categoria_vagas CHECK (vagas IS NULL OR vagas BETWEEN 1 AND 10000)
);

CREATE INDEX ix_categorias_campeonato ON categorias_campeonato (campeonato_id);

CREATE TRIGGER trg_categorias_campeonato_updated_at
  BEFORE UPDATE ON categorias_campeonato
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE inscricoes_campeonato (
  id              uuid              PRIMARY KEY DEFAULT gen_random_uuid(),
  categoria_id    uuid              NOT NULL REFERENCES categorias_campeonato (id) ON DELETE RESTRICT,
  user_id         uuid              NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  status          inscricao_status  NOT NULL DEFAULT 'pendente',
  -- taxa de inscrição paga (controle simples; não lança no caixa)
  pago            boolean           NOT NULL DEFAULT false,
  created_at      timestamptz       NOT NULL DEFAULT now(),
  updated_at      timestamptz       NOT NULL DEFAULT now()
);

-- Uma inscrição viva por aluno por categoria; cancelada libera nova inscrição.
CREATE UNIQUE INDEX uq_inscricao_viva ON inscricoes_campeonato (categoria_id, user_id)
  WHERE status <> 'cancelada';
CREATE INDEX ix_inscricoes_user ON inscricoes_campeonato (user_id);

CREATE TRIGGER trg_inscricoes_campeonato_updated_at
  BEFORE UPDATE ON inscricoes_campeonato
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Só alunos se inscrevem (mesma função de attendance/turma_alunos).
CREATE TRIGGER trg_inscricoes_campeonato_role
  BEFORE INSERT OR UPDATE OF user_id ON inscricoes_campeonato
  FOR EACH ROW EXECUTE FUNCTION fn_assert_role_aluno();
