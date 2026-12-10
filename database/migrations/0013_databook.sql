-- =====================================================================
-- 0013 — Databook do aluno
--
--   tecnicas               currículo da academia (por modalidade)
--   requisitos_graduacao   técnica × graduação: obrigatória, recomendada ou
--                          PROIBIDA naquela graduação
--   progresso_tecnica      checklist do aluno: estudando → dominado (fila do
--                          professor) → validado (o professor viu no tatame)
--   treinos, treino_tecnicas  registro de evolução (data, RPE, anotações)
--   metas, meta_registros  objetivos e a evolução deles ao longo dos meses
--   midias                 vídeos (bucket S3/R2; aqui só a chave e os metadados)
--   databook_config        ajustes da academia (trava de graduação)
--
-- Graduação = a cor normalizada da faixa no Jiu-Jitsu (lib/faixas.ts:
-- "Faixa azul" → azul, "Cinza e branca" → cinza, coral → coral) ou o nível
-- técnico nas demais modalidades (iniciante/intermediario/avancado). O
-- currículo de uma graduação é o que o aluno precisa dominar ENQUANTO está
-- nela para poder subir; as proibidas valem para quem está nela.
--
-- "Proibida" é por graduação, e não um booleano na técnica: a chave de joelho
-- é proibida até a roxa e faz parte do currículo da marrom.
--
-- tecnicas/requisitos/databook_config não referenciam users: o currículo é da
-- academia e sobrevive à saída de quem o cadastrou.
-- =====================================================================

CREATE TYPE requisito_tipo   AS ENUM ('obrigatoria', 'recomendada', 'proibida');
CREATE TYPE progresso_status AS ENUM ('estudando', 'dominado', 'validado');
CREATE TYPE meta_status      AS ENUM ('ativa', 'concluida', 'arquivada');
CREATE TYPE midia_status     AS ENUM ('enviando', 'pronta');

CREATE TABLE tecnicas (
  id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  modalidade  modalidade   NOT NULL,
  nome        varchar(80)  NOT NULL,
  categoria   varchar(40)  NOT NULL,
  descricao   text,
  ativa       boolean      NOT NULL DEFAULT true,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_tecnica_nome      CHECK (length(btrim(nome)) >= 2),
  CONSTRAINT ck_tecnica_categoria CHECK (length(btrim(categoria)) >= 2),
  CONSTRAINT ck_tecnica_descricao CHECK (descricao IS NULL OR length(descricao) <= 2000)
);
CREATE UNIQUE INDEX uq_tecnica_nome ON tecnicas (modalidade, lower(nome));

CREATE TABLE requisitos_graduacao (
  tecnica_id  uuid            NOT NULL REFERENCES tecnicas (id) ON DELETE CASCADE,
  graduacao   varchar(20)     NOT NULL,
  tipo        requisito_tipo  NOT NULL,
  PRIMARY KEY (tecnica_id, graduacao),
  CONSTRAINT ck_requisito_graduacao CHECK (graduacao ~ '^[a-z_]{3,20}$')
);
CREATE INDEX ix_requisitos_graduacao ON requisitos_graduacao (graduacao);

CREATE TABLE progresso_tecnica (
  user_id               uuid              NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  tecnica_id            uuid              NOT NULL REFERENCES tecnicas (id) ON DELETE CASCADE,
  status                progresso_status  NOT NULL DEFAULT 'estudando',
  vezes_estudada        integer           NOT NULL DEFAULT 0,
  ultimo_estudo         date,
  dominado_em           timestamptz,
  validado_em           timestamptz,
  validado_por          uuid              REFERENCES users (id) ON DELETE SET NULL,
  -- recado do professor ao validar ou devolver ("ajuste a pegada na gola")
  observacao_professor  varchar(500),
  updated_at            timestamptz       NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tecnica_id),
  CONSTRAINT ck_progresso_vezes     CHECK (vezes_estudada >= 0),
  CONSTRAINT ck_progresso_validado  CHECK ((status = 'validado') = (validado_em IS NOT NULL)),
  CONSTRAINT ck_progresso_dominado  CHECK (status <> 'dominado' OR dominado_em IS NOT NULL)
);
-- fila de validação do professor (mais antigos primeiro)
CREATE INDEX ix_progresso_fila ON progresso_tecnica (dominado_em) WHERE status = 'dominado';

CREATE TABLE treinos (
  id           uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  data         date         NOT NULL,
  -- esforço percebido (escala de Borg CR-10): 1 muito leve … 10 máximo
  rpe          smallint     NOT NULL,
  duracao_min  smallint,
  anotacoes    text,
  created_at   timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_treino_rpe       CHECK (rpe BETWEEN 1 AND 10),
  CONSTRAINT ck_treino_duracao   CHECK (duracao_min IS NULL OR duracao_min BETWEEN 1 AND 600),
  CONSTRAINT ck_treino_anotacoes CHECK (anotacoes IS NULL OR length(anotacoes) <= 2000)
);
CREATE INDEX ix_treinos_aluno ON treinos (user_id, data DESC, created_at DESC);

CREATE TABLE treino_tecnicas (
  treino_id   uuid  NOT NULL REFERENCES treinos (id) ON DELETE CASCADE,
  tecnica_id  uuid  NOT NULL REFERENCES tecnicas (id) ON DELETE CASCADE,
  PRIMARY KEY (treino_id, tecnica_id)
);

CREATE TABLE metas (
  id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  titulo        varchar(120)  NOT NULL,
  descricao     text,
  tecnica_id    uuid          REFERENCES tecnicas (id) ON DELETE SET NULL,
  prazo         date,
  status        meta_status   NOT NULL DEFAULT 'ativa',
  progresso     smallint      NOT NULL DEFAULT 0,
  criada_por    uuid          REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now(),
  concluida_em  timestamptz,
  CONSTRAINT ck_meta_titulo     CHECK (length(btrim(titulo)) >= 3),
  CONSTRAINT ck_meta_descricao  CHECK (descricao IS NULL OR length(descricao) <= 1000),
  CONSTRAINT ck_meta_progresso  CHECK (progresso BETWEEN 0 AND 100),
  CONSTRAINT ck_meta_concluida  CHECK ((status = 'concluida') = (concluida_em IS NOT NULL))
);
CREATE INDEX ix_metas_aluno ON metas (user_id, status, created_at DESC);

CREATE TABLE meta_registros (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  meta_id         uuid          NOT NULL REFERENCES metas (id) ON DELETE CASCADE,
  progresso       smallint      NOT NULL,
  nota            varchar(500),
  registrado_por  uuid          REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_meta_registro_progresso CHECK (progresso BETWEEN 0 AND 100)
);
CREATE INDEX ix_meta_registros ON meta_registros (meta_id, created_at DESC);

CREATE TABLE midias (
  id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  -- chave do objeto no bucket (aleatória; nunca vem do cliente)
  chave         varchar(200)  NOT NULL,
  -- NULL = demonstração da academia (visível a todos); senão, vídeo do aluno
  aluno_id      uuid          REFERENCES users (id) ON DELETE CASCADE,
  tecnica_id    uuid          REFERENCES tecnicas (id) ON DELETE SET NULL,
  titulo        varchar(120)  NOT NULL,
  mime          varchar(40)   NOT NULL,
  tamanho       bigint        NOT NULL,
  status        midia_status  NOT NULL DEFAULT 'enviando',
  enviado_por   uuid          REFERENCES users (id) ON DELETE SET NULL,
  feedback      text,
  feedback_por  uuid          REFERENCES users (id) ON DELETE SET NULL,
  feedback_em   timestamptz,
  created_at    timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT uq_midia_chave     UNIQUE (chave),
  CONSTRAINT ck_midia_titulo    CHECK (length(btrim(titulo)) >= 2),
  CONSTRAINT ck_midia_tamanho   CHECK (tamanho > 0),
  CONSTRAINT ck_midia_feedback  CHECK (feedback IS NULL OR length(feedback) <= 2000)
);
CREATE INDEX ix_midias_aluno   ON midias (aluno_id, created_at DESC);
CREATE INDEX ix_midias_tecnica ON midias (tecnica_id) WHERE aluno_id IS NULL;

CREATE TABLE databook_config (
  id               boolean  PRIMARY KEY DEFAULT true CHECK (id),
  -- Ligada: só troca de faixa/nível quem tem todas as técnicas obrigatórias
  -- da graduação atual validadas (o gestor pode liberar uma exceção).
  -- Desligada por padrão: o currículo pronto não trava, de um dia para o
  -- outro, as promoções de quem ainda não tem nada validado no app.
  trava_graduacao  boolean  NOT NULL DEFAULT false
);
INSERT INTO databook_config DEFAULT VALUES;

-- ---------------------------------------------------------------------
-- Currículo inicial de Jiu-Jitsu (editável pelo gestor no app)
-- ---------------------------------------------------------------------
INSERT INTO tecnicas (modalidade, nome, categoria, descricao)
SELECT 'jiu_jitsu', v.nome, v.categoria, v.descricao
  FROM (VALUES
  -- Fundamentos
  ('Postura base', 'Fundamentos', 'Base em pé e de joelhos: quadril baixo, mãos ativas, peso distribuído.'),
  ('Rolamento para frente e para trás', 'Fundamentos', 'Rolar sobre o ombro, sem apoiar a cabeça no chão.'),
  ('Queda de costas (ukemi)', 'Fundamentos', 'Amortecer a queda batendo os braços e protegendo a cabeça.'),
  ('Fuga de quadril', 'Fundamentos', 'Deslocar o quadril para criar espaço e repor a guarda.'),
  ('Levantada técnica', 'Fundamentos', 'Levantar do chão protegido, sem dar as costas.'),
  ('Ponte (upa)', 'Fundamentos', 'Elevar o quadril com força das pernas para desequilibrar quem está por cima.'),
  -- Quedas
  ('Puxada para a guarda', 'Quedas', 'Sentar com pegada firme e fechar a guarda com segurança.'),
  ('Baiana (double leg)', 'Quedas', 'Entrada nas duas pernas com o quadril baixo e a cabeça por fora.'),
  ('Single leg', 'Quedas', 'Entrada numa perna e finalização da queda com controle.'),
  ('O-soto-gari', 'Quedas', 'Grande ceifada por fora, do judô.'),
  ('O-uchi-gari', 'Quedas', 'Grande ceifada por dentro, do judô.'),
  ('Ippon-seoi-nage', 'Quedas', 'Projeção de ombro com uma pegada na manga.'),
  -- Guarda
  ('Guarda fechada', 'Guarda', 'Quebra de postura, controle de mangas e gola.'),
  ('Meia-guarda', 'Guarda', 'Enquadramento, underhook e recuperação de guarda.'),
  ('Guarda De la Riva', 'Guarda', 'Gancho por fora e controle do tornozelo e da manga.'),
  ('Guarda aranha', 'Guarda', 'Pés nos bíceps com pegada nas mangas.'),
  ('Guarda borboleta', 'Guarda', 'Ganchos por dentro das coxas, postura sentada.'),
  ('Guarda laçada', 'Guarda', 'Perna laçando o braço com pegada na manga.'),
  ('Guarda X', 'Guarda', 'Pernas em X sob a base de quem está em pé.'),
  ('Meia-guarda profunda', 'Guarda', 'Entrada por baixo da perna para varrer a base.'),
  ('Berimbolo', 'Guarda', 'Inversão a partir da De la Riva para pegar as costas.'),
  ('Guarda 50/50', 'Guarda', 'Pernas espelhadas; controle e saídas.'),
  ('Retomada de guarda', 'Guarda', 'Recuperar a guarda quando ela está sendo passada.'),
  -- Raspagens
  ('Raspagem de tesoura', 'Raspagens', 'Da guarda fechada: gola e manga, pernas em tesoura.'),
  ('Raspagem de quadril', 'Raspagens', 'Da guarda fechada: sentar e virar sobre a base.'),
  ('Raspagem de gancho da borboleta', 'Raspagens', 'Elevar com o gancho, travando o braço do lado da queda.'),
  ('Raspagem pêndulo', 'Raspagens', 'Flower sweep: balanço da perna para virar a base.'),
  ('Raspagem da De la Riva', 'Raspagens', 'Desequilibrar para trás com o gancho e a pegada no tornozelo.'),
  ('Raspagem da aranha', 'Raspagens', 'Esticar uma perna e puxar a manga oposta.'),
  ('Raspagem da guarda X', 'Raspagens', 'Abrir as pernas para derrubar a base em pé.'),
  ('Raspagem da meia-guarda por baixo', 'Raspagens', 'Da meia-guarda profunda ou com underhook.'),
  -- Passagens
  ('Abertura da guarda fechada em pé', 'Passagens', 'Postura, controle do quadril e abertura das pernas.'),
  ('Passagem por baixo da perna', 'Passagens', 'Empilhar e passar com o ombro pressionando.'),
  ('Passagem toreando', 'Passagens', 'Controlar as calças e contornar as pernas.'),
  ('Passagem de joelho atravessado', 'Passagens', 'Knee slice: o joelho corta a coxa até os cem quilos.'),
  ('Passagem over-under', 'Passagens', 'Um braço por cima e outro por baixo, pressão de ombro.'),
  ('Leg drag', 'Passagens', 'Arrastar as pernas para o lado e estabilizar.'),
  ('Passagem da meia-guarda', 'Passagens', 'Neutralizar o underhook e liberar a perna.'),
  ('Passagem da De la Riva', 'Passagens', 'Desfazer o gancho e passar com pressão.'),
  -- Controle
  ('Montada', 'Controle', 'Joelhos altos, quadril pesado, mãos de base.'),
  ('Cem quilos', 'Controle', 'Controle lateral com peito no peito.'),
  ('Joelho na barriga', 'Controle', 'Pressão com o joelho e mobilidade para atacar.'),
  ('Pegada das costas', 'Controle', 'Ganchos e cinto de segurança.'),
  ('Pegada das costas da tartaruga', 'Controle', 'Entrar com o primeiro gancho e rolar se preciso.'),
  ('Transições entre posições', 'Controle', 'Montada, cem quilos e joelho na barriga sem perder o controle.'),
  ('Norte-sul', 'Controle', 'Controle invertido sobre o peito.'),
  ('Montada técnica', 'Controle', 'Montada lateral que antecede as costas.'),
  -- Finalizações
  ('Armlock da guarda', 'Finalizações', 'Quadril alto, joelhos fechados, polegar do adversário para cima.'),
  ('Armlock da montada', 'Finalizações', 'Girar sobre o braço mantendo o peso nos quadris.'),
  ('Americana', 'Finalizações', 'Chave de ombro em "L" a partir de cima.'),
  ('Kimura', 'Finalizações', 'Chave de ombro com a pegada figura-quatro.'),
  ('Estrangulamento cruzado', 'Finalizações', 'Da guarda ou da montada, com as duas mãos na gola.'),
  ('Mata-leão', 'Finalizações', 'Estrangulamento pelas costas.'),
  ('Triângulo', 'Finalizações', 'Estrangulamento com as pernas, um braço dentro.'),
  ('Omoplata', 'Finalizações', 'Chave de ombro com as pernas.'),
  ('Estrangulamento relógio', 'Finalizações', 'Na tartaruga, com a gola e o peso do corpo.'),
  ('Ezequiel', 'Finalizações', 'Estrangulamento com a manga, por dentro.'),
  ('Guilhotina', 'Finalizações', 'Estrangulamento frontal com o braço.'),
  ('Chave de pé reta', 'Finalizações', 'Chave de tornozelo com a perna por fora.'),
  ('Chave de punho', 'Finalizações', 'Flexão do punho a partir de várias posições.'),
  ('Arm-triangle', 'Finalizações', 'Estrangulamento de braço (katagatame).'),
  ('Arco e flecha', 'Finalizações', 'Estrangulamento com a gola pelas costas.'),
  ('Armlock invertido', 'Finalizações', 'Chave de cotovelo pelo lado de fora do braço.'),
  ('Darce', 'Finalizações', 'Estrangulamento de braço por baixo da axila.'),
  ('Mão de vaca', 'Finalizações', 'Chave de punho com o braço preso no tronco.'),
  ('Chave de joelho', 'Finalizações', 'Hiperextensão do joelho.'),
  ('Chave de dedão', 'Finalizações', 'Toe hold: torção do pé com a pegada figura-quatro.'),
  ('Esmaga-panturrilha', 'Finalizações', 'Compressão da panturrilha com o braço ou a canela.'),
  ('Chave de bíceps', 'Finalizações', 'Compressão do bíceps com o antebraço ou a canela.'),
  ('Chave de calcanhar', 'Finalizações', 'Heel hook: torção do calcanhar, de alto risco para o joelho.'),
  ('Torção de joelho com reaping', 'Finalizações', 'Perna cruzando por fora o quadril do adversário, torcendo o joelho.'),
  ('Torção de coluna', 'Finalizações', 'Chave cervical ou de coluna sem estrangulamento.'),
  -- Fugas e defesas
  ('Fuga da montada com upa', 'Fugas e defesas', 'Prender braço e perna do mesmo lado e fazer a ponte.'),
  ('Fuga da montada cotovelo-joelho', 'Fugas e defesas', 'Encaixar o joelho e repor a meia-guarda.'),
  ('Fuga dos cem quilos', 'Fugas e defesas', 'Enquadrar, fugir o quadril e repor a guarda.'),
  ('Defesa do mata-leão', 'Fugas e defesas', 'Proteger o pescoço e escapar para o lado certo.'),
  ('Fuga das costas', 'Fugas e defesas', 'Desfazer os ganchos e virar para dentro.'),
  ('Defesa do triângulo', 'Fugas e defesas', 'Postura e saída antes de o triângulo fechar.'),
  ('Defesa da guilhotina', 'Fugas e defesas', 'Proteger a traqueia e passar para o lado.'),
  ('Defesa da chave de pé reta', 'Fugas e defesas', 'Bota no quadril e saída girando para o lado certo.'),
  ('Fuga do norte-sul', 'Fugas e defesas', 'Enquadrar a cabeça e girar para a guarda.'),
  ('Defesa da chave de joelho', 'Fugas e defesas', 'Proteger o calcanhar e girar para o lado da pressão.'),
  ('Defesa da chave de dedão', 'Fugas e defesas', 'Apontar o pé e livrar a pegada.'),
  -- Quedas proibidas (constam do currículo só como alerta)
  ('Tesoura voadora', 'Quedas', 'Kani basami: projeção saltando com as pernas em tesoura.'),
  ('Bate-estaca', 'Quedas', 'Slam: levantar e jogar o adversário que está na guarda.'),
  -- Estratégia e didática
  ('Encadeamento de ataques', 'Estratégia e didática', 'Ligar duas ou três finalizações a partir da mesma posição.'),
  ('Plano de jogo pessoal', 'Estratégia e didática', 'Posições, ataques e defesas preferidos, de pé ao chão.'),
  ('Ensino dos fundamentos', 'Estratégia e didática', 'Ensinar com segurança os fundamentos da faixa branca.'),
  ('Conduzir uma aula completa', 'Estratégia e didática', 'Aquecimento, técnica, drills e treino livre.'),
  ('Regras de arbitragem', 'Estratégia e didática', 'Pontuação, vantagens e punições das competições.')
  ) AS v(nome, categoria, descricao);

-- Requisitos: (técnica, tipo, graduações em que vale). Primeiro numa tabela
-- temporária, para a migração falhar se algum nome não bater com a técnica.
CREATE TEMP TABLE requisitos_seed (nome text, tipo text, graduacoes text[]) ON COMMIT DROP;
INSERT INTO requisitos_seed (nome, tipo, graduacoes) VALUES
  -- Faixa branca → currículo para a azul
  ('Postura base', 'obrigatoria', ARRAY['branca']),
  ('Rolamento para frente e para trás', 'obrigatoria', ARRAY['branca']),
  ('Queda de costas (ukemi)', 'obrigatoria', ARRAY['branca']),
  ('Fuga de quadril', 'obrigatoria', ARRAY['branca']),
  ('Levantada técnica', 'obrigatoria', ARRAY['branca']),
  ('Ponte (upa)', 'obrigatoria', ARRAY['branca']),
  ('Puxada para a guarda', 'obrigatoria', ARRAY['branca']),
  ('Baiana (double leg)', 'obrigatoria', ARRAY['branca']),
  ('O-soto-gari', 'recomendada', ARRAY['branca']),
  ('Guarda fechada', 'obrigatoria', ARRAY['branca']),
  ('Raspagem de tesoura', 'obrigatoria', ARRAY['branca']),
  ('Raspagem de quadril', 'obrigatoria', ARRAY['branca']),
  ('Abertura da guarda fechada em pé', 'obrigatoria', ARRAY['branca']),
  ('Passagem por baixo da perna', 'obrigatoria', ARRAY['branca']),
  ('Montada', 'obrigatoria', ARRAY['branca']),
  ('Cem quilos', 'obrigatoria', ARRAY['branca']),
  ('Joelho na barriga', 'recomendada', ARRAY['branca']),
  ('Pegada das costas', 'obrigatoria', ARRAY['branca']),
  ('Armlock da guarda', 'obrigatoria', ARRAY['branca']),
  ('Armlock da montada', 'obrigatoria', ARRAY['branca']),
  ('Americana', 'obrigatoria', ARRAY['branca']),
  ('Kimura', 'obrigatoria', ARRAY['branca']),
  ('Estrangulamento cruzado', 'obrigatoria', ARRAY['branca']),
  ('Mata-leão', 'obrigatoria', ARRAY['branca']),
  ('Triângulo', 'recomendada', ARRAY['branca']),
  ('Fuga da montada com upa', 'obrigatoria', ARRAY['branca']),
  ('Fuga da montada cotovelo-joelho', 'obrigatoria', ARRAY['branca']),
  ('Fuga dos cem quilos', 'obrigatoria', ARRAY['branca']),
  ('Defesa do mata-leão', 'recomendada', ARRAY['branca']),
  -- Faixa azul → roxa
  ('Single leg', 'obrigatoria', ARRAY['azul']),
  ('O-uchi-gari', 'recomendada', ARRAY['azul']),
  ('Ippon-seoi-nage', 'recomendada', ARRAY['azul']),
  ('Meia-guarda', 'obrigatoria', ARRAY['azul']),
  ('Guarda De la Riva', 'obrigatoria', ARRAY['azul']),
  ('Guarda aranha', 'obrigatoria', ARRAY['azul']),
  ('Guarda borboleta', 'recomendada', ARRAY['azul']),
  ('Retomada de guarda', 'obrigatoria', ARRAY['azul']),
  ('Raspagem de gancho da borboleta', 'obrigatoria', ARRAY['azul']),
  ('Raspagem pêndulo', 'obrigatoria', ARRAY['azul']),
  ('Raspagem da De la Riva', 'obrigatoria', ARRAY['azul']),
  ('Raspagem da aranha', 'recomendada', ARRAY['azul']),
  ('Passagem toreando', 'obrigatoria', ARRAY['azul']),
  ('Passagem de joelho atravessado', 'obrigatoria', ARRAY['azul']),
  ('Passagem over-under', 'recomendada', ARRAY['azul']),
  ('Transições entre posições', 'obrigatoria', ARRAY['azul']),
  ('Pegada das costas da tartaruga', 'obrigatoria', ARRAY['azul']),
  ('Triângulo', 'obrigatoria', ARRAY['azul']),
  ('Omoplata', 'obrigatoria', ARRAY['azul']),
  ('Estrangulamento relógio', 'obrigatoria', ARRAY['azul']),
  ('Ezequiel', 'recomendada', ARRAY['azul']),
  ('Guilhotina', 'obrigatoria', ARRAY['azul']),
  ('Chave de pé reta', 'obrigatoria', ARRAY['azul']),
  ('Fuga das costas', 'obrigatoria', ARRAY['azul']),
  ('Defesa do triângulo', 'obrigatoria', ARRAY['azul']),
  ('Defesa da guilhotina', 'recomendada', ARRAY['azul']),
  -- Faixa roxa → marrom
  ('Guarda X', 'obrigatoria', ARRAY['roxa']),
  ('Guarda laçada', 'obrigatoria', ARRAY['roxa']),
  ('Meia-guarda profunda', 'recomendada', ARRAY['roxa']),
  ('Berimbolo', 'recomendada', ARRAY['roxa']),
  ('Raspagem da guarda X', 'obrigatoria', ARRAY['roxa']),
  ('Raspagem da meia-guarda por baixo', 'obrigatoria', ARRAY['roxa']),
  ('Leg drag', 'obrigatoria', ARRAY['roxa']),
  ('Passagem da meia-guarda', 'obrigatoria', ARRAY['roxa']),
  ('Passagem da De la Riva', 'obrigatoria', ARRAY['roxa']),
  ('Norte-sul', 'obrigatoria', ARRAY['roxa']),
  ('Montada técnica', 'obrigatoria', ARRAY['roxa']),
  ('Arm-triangle', 'obrigatoria', ARRAY['roxa']),
  ('Arco e flecha', 'obrigatoria', ARRAY['roxa']),
  ('Armlock invertido', 'recomendada', ARRAY['roxa']),
  ('Darce', 'recomendada', ARRAY['roxa']),
  ('Mão de vaca', 'recomendada', ARRAY['roxa']),
  ('Defesa da chave de pé reta', 'obrigatoria', ARRAY['roxa']),
  ('Fuga do norte-sul', 'obrigatoria', ARRAY['roxa']),
  ('Encadeamento de ataques', 'obrigatoria', ARRAY['roxa']),
  -- Faixa marrom → preta
  ('Chave de joelho', 'obrigatoria', ARRAY['marrom']),
  ('Chave de dedão', 'obrigatoria', ARRAY['marrom']),
  ('Esmaga-panturrilha', 'obrigatoria', ARRAY['marrom']),
  ('Chave de bíceps', 'obrigatoria', ARRAY['marrom']),
  ('Defesa da chave de joelho', 'obrigatoria', ARRAY['marrom']),
  ('Defesa da chave de dedão', 'obrigatoria', ARRAY['marrom']),
  ('Guarda 50/50', 'recomendada', ARRAY['marrom']),
  ('Plano de jogo pessoal', 'obrigatoria', ARRAY['marrom']),
  ('Ensino dos fundamentos', 'obrigatoria', ARRAY['marrom']),
  -- Faixa preta (graus)
  ('Conduzir uma aula completa', 'obrigatoria', ARRAY['preta']),
  ('Regras de arbitragem', 'recomendada', ARRAY['preta']),

  -- Proibidas (base: tabela de técnicas ilegais da IBJJF, competição de
  -- kimono; a academia confere a edição vigente e ajusta no app).
  -- Para todas as faixas, no kimono:
  ('Chave de calcanhar', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa','marrom','preta','coral','vermelha']),
  ('Torção de joelho com reaping', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa','marrom','preta','coral','vermelha']),
  ('Torção de coluna', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa','marrom','preta','coral','vermelha']),
  ('Bate-estaca', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa','marrom','preta','coral','vermelha']),
  ('Tesoura voadora', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa','marrom','preta','coral','vermelha']),
  -- Liberadas só a partir da marrom (adulto):
  ('Chave de joelho', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa']),
  ('Chave de dedão', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa']),
  ('Esmaga-panturrilha', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa']),
  ('Chave de bíceps', 'proibida', ARRAY['cinza','amarela','laranja','verde','branca','azul','roxa']),
  -- Proibidas para as faixas infantis:
  ('Chave de pé reta', 'proibida', ARRAY['cinza','amarela','laranja','verde']),
  ('Chave de punho', 'proibida', ARRAY['cinza','amarela','laranja','verde']);

DO $$
DECLARE faltando text;
BEGIN
  SELECT string_agg(DISTINCT s.nome, ', ') INTO faltando
    FROM requisitos_seed s
   WHERE NOT EXISTS (SELECT 1 FROM tecnicas t WHERE t.modalidade = 'jiu_jitsu' AND t.nome = s.nome);
  IF faltando IS NOT NULL THEN
    RAISE EXCEPTION 'Currículo inicial: requisito sem técnica cadastrada: %', faltando;
  END IF;
END $$;

INSERT INTO requisitos_graduacao (tecnica_id, graduacao, tipo)
SELECT t.id, g.graduacao, s.tipo::requisito_tipo
  FROM requisitos_seed s
  CROSS JOIN LATERAL unnest(s.graduacoes) AS g(graduacao)
  JOIN tecnicas t ON t.modalidade = 'jiu_jitsu' AND t.nome = s.nome;
