-- =====================================================================
-- ADOÇÃO da migração 0008_perfil_aluno.sql (tabela `fotos` e perfil do aluno)
--
-- Situação: o objeto da 0008 já existe no banco (aplicado fora do
-- migrate.js), mas `schema_migrations` não tem o registro. O migrador tenta
-- aplicá-la de novo e falha com 42P07 (relation "fotos" already exists).
--
-- A 0008 NÃO cria só `fotos`: ela é uma transação única que também cria
-- colunas/constraints em `aluno_profile`, uma função e um trigger. Por isso
-- este script confere TUDO o que a 0008 cria antes de registrá-la. Se faltar
-- ou divergir qualquer item, RAISE EXCEPTION aborta e nada é gravado.
--
-- Checksum = sha256 do arquivo database/migrations/0008_perfil_aluno.sql com
-- CRLF→LF (mesmo cálculo do apps/api/src/migrate.ts); é o mesmo valor
-- travado no teste de integridade das migrações.
--
-- Uso:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f adotar_0008_perfil_aluno.sql
-- Depois: node apps/api/dist/migrate.js  (aplica 0009 e 0010 normalmente)
-- =====================================================================

BEGIN;

-- Mesma chave do migrate.ts: não roda junto com um deploy/migração.
SELECT pg_advisory_xact_lock(72106401);

DO $adocao$
DECLARE
  c_nome     CONSTANT text := 'migrations/0008_perfil_aluno.sql';
  c_checksum CONSTANT text := '1162c62a2a9bdc1583e9336afacfd45c0909a3717d0ab3d38246a23a1e59b9f1';
  v_schema   text := current_schema();
  v_reg      text;
  v_def      text;
  v_n        int;
  r          record;
BEGIN
  -- ------------------------------------------------------------------
  -- 0. Pré-condições do registro de migrações
  -- ------------------------------------------------------------------
  IF to_regclass('schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: tabela schema_migrations não existe; rode o migrate.js primeiro';
  END IF;

  SELECT checksum INTO v_reg FROM schema_migrations WHERE name = c_nome;
  IF FOUND THEN
    IF v_reg = c_checksum THEN
      RAISE NOTICE 'ADOÇÃO 0008: já registrada com o checksum correto; nada a fazer';
      RETURN;
    END IF;
    RAISE EXCEPTION 'ADOÇÃO 0008: já registrada com checksum DIFERENTE (%)', v_reg;
  END IF;

  -- A 0008 depende das anteriores; registrar fora de ordem esconderia um buraco.
  SELECT string_agg(m, ', ') INTO v_reg
    FROM unnest(ARRAY[
      'schema.sql',
      'migrations/0002_runtime.sql',
      'migrations/0003_search.sql',
      'migrations/0004_papeis_modalidades.sql',
      'migrations/0005_cadastro_aluno.sql',
      'migrations/0006_ajustes_ficha_professor.sql',
      'migrations/0007_convites.sql'
    ]) AS m
   WHERE NOT EXISTS (SELECT 1 FROM schema_migrations s WHERE s.name = m);
  IF v_reg IS NOT NULL THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: migrações anteriores não registradas: %', v_reg;
  END IF;

  SELECT string_agg(name, ', ') INTO v_reg
    FROM schema_migrations
   WHERE name IN ('migrations/0009_loja_catalogo.sql', 'migrations/0010_turmas.sql');
  IF v_reg IS NOT NULL THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: migrações POSTERIORES já registradas (%); estado inconsistente, investigar antes', v_reg;
  END IF;

  -- ------------------------------------------------------------------
  -- 1. Tabela fotos: existência e colunas exatas
  -- ------------------------------------------------------------------
  IF to_regclass('fotos') IS NULL THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: tabela fotos não existe; a 0008 não foi aplicada, deixe o migrate.js aplicá-la';
  END IF;

  FOR r IN
    SELECT e.coluna, e.tipo, e.tam, e.nulo, e.padrao, c.data_type, c.character_maximum_length,
           c.is_nullable, c.column_default
      FROM (VALUES
              ('id',         'uuid',                     NULL::int, 'NO', 'gen_random_uuid()'),
              ('user_id',    'uuid',                     NULL,      'NO', NULL),
              ('mime',       'character varying',        20,        'NO', NULL),
              ('dados',      'bytea',                    NULL,      'NO', NULL),
              ('created_at', 'timestamp with time zone', NULL,      'NO', 'now()')
           ) AS e(coluna, tipo, tam, nulo, padrao)
      LEFT JOIN information_schema.columns c
        ON c.table_schema = v_schema AND c.table_name = 'fotos' AND c.column_name = e.coluna
  LOOP
    IF r.data_type IS NULL THEN
      RAISE EXCEPTION 'ADOÇÃO 0008: fotos.% ausente', r.coluna;
    END IF;
    IF r.data_type <> r.tipo
       OR r.character_maximum_length IS DISTINCT FROM r.tam
       OR r.is_nullable <> r.nulo
       OR r.column_default IS DISTINCT FROM r.padrao THEN
      RAISE EXCEPTION 'ADOÇÃO 0008: fotos.% divergente (tipo=% tam=% nulo=% default=%; esperado tipo=% tam=% nulo=% default=%)',
        r.coluna, r.data_type, r.character_maximum_length, r.is_nullable, r.column_default,
        r.tipo, r.tam, r.nulo, r.padrao;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_n FROM information_schema.columns
   WHERE table_schema = v_schema AND table_name = 'fotos';
  IF v_n <> 5 THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: fotos tem % colunas (esperado 5)', v_n;
  END IF;

  -- ------------------------------------------------------------------
  -- 2. Colunas novas de aluno_profile
  -- ------------------------------------------------------------------
  FOR r IN
    SELECT e.coluna, e.tipo, e.tam, e.prec, e.esc, c.data_type, c.character_maximum_length,
           c.numeric_precision, c.numeric_scale, c.is_nullable, c.column_default
      FROM (VALUES
              ('foto_url',               'character varying',        300,       NULL::int, NULL::int),
              ('altura',                 'numeric',                  NULL,      3,         2),
              ('peso',                   'numeric',                  NULL,      5,         2),
              ('medidas_atualizadas_em', 'timestamp with time zone', NULL,      NULL,      NULL)
           ) AS e(coluna, tipo, tam, prec, esc)
      LEFT JOIN information_schema.columns c
        ON c.table_schema = v_schema AND c.table_name = 'aluno_profile' AND c.column_name = e.coluna
  LOOP
    IF r.data_type IS NULL THEN
      RAISE EXCEPTION 'ADOÇÃO 0008: aluno_profile.% ausente', r.coluna;
    END IF;
    IF r.data_type <> r.tipo
       OR r.character_maximum_length IS DISTINCT FROM r.tam
       OR (r.tipo = 'numeric' AND (r.numeric_precision IS DISTINCT FROM r.prec
                                   OR r.numeric_scale IS DISTINCT FROM r.esc))
       OR r.is_nullable <> 'YES'
       OR r.column_default IS NOT NULL THEN
      RAISE EXCEPTION 'ADOÇÃO 0008: aluno_profile.% divergente (tipo=% tam=% prec=% esc=% nulo=% default=%)',
        r.coluna, r.data_type, r.character_maximum_length, r.numeric_precision, r.numeric_scale,
        r.is_nullable, r.column_default;
    END IF;
  END LOOP;

  -- ------------------------------------------------------------------
  -- 3. Constraints (definição exata e já validadas)
  -- ------------------------------------------------------------------
  FOR r IN
    SELECT e.tabela, e.nome, e.def AS esperado, pg_get_constraintdef(k.oid) AS achado, k.convalidated
      FROM (VALUES
              ('fotos', 'fotos_pkey',
               'PRIMARY KEY (id)'),
              ('fotos', 'fotos_user_id_fkey',
               'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE'),
              ('fotos', 'ck_foto_mime',
               'CHECK (((mime)::text = ANY ((ARRAY[''image/webp''::character varying, ''image/jpeg''::character varying])::text[])))'),
              ('fotos', 'ck_foto_tamanho',
               'CHECK (((octet_length(dados) >= 100) AND (octet_length(dados) <= 524288)))'),
              ('aluno_profile', 'ck_aluno_foto_url',
               'CHECK (((foto_url IS NULL) OR ((foto_url)::text ~ ''^/api/v1/fotos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$''::text) OR ((foto_url)::text ~ ''^https://[^\s]+$''::text)))'),
              ('aluno_profile', 'ck_aluno_altura',
               'CHECK (((altura IS NULL) OR ((altura >= 0.50) AND (altura <= 2.50))))'),
              ('aluno_profile', 'ck_aluno_peso',
               'CHECK (((peso IS NULL) OR ((peso >= (10)::numeric) AND (peso <= (300)::numeric))))')
           ) AS e(tabela, nome, def)
      LEFT JOIN pg_constraint k
        ON k.conname = e.nome
       AND k.conrelid = to_regclass(quote_ident(v_schema) || '.' || quote_ident(e.tabela))
  LOOP
    IF r.achado IS NULL THEN
      RAISE EXCEPTION 'ADOÇÃO 0008: constraint %.% ausente', r.tabela, r.nome;
    END IF;
    IF r.achado <> r.esperado THEN
      RAISE EXCEPTION 'ADOÇÃO 0008: constraint %.% divergente. Encontrada: %  Esperada: %',
        r.tabela, r.nome, r.achado, r.esperado;
    END IF;
    IF NOT r.convalidated THEN
      RAISE EXCEPTION 'ADOÇÃO 0008: constraint %.% existe mas está NOT VALID', r.tabela, r.nome;
    END IF;
  END LOOP;

  -- fotos não pode ter constraints extras (ex.: um CHECK mais frouxo/apertado com outro nome)
  SELECT string_agg(conname, ', ') INTO v_reg FROM pg_constraint
   WHERE conrelid = 'fotos'::regclass
     AND conname NOT IN ('fotos_pkey', 'fotos_user_id_fkey', 'ck_foto_mime', 'ck_foto_tamanho')
     AND contype <> 'n';  -- PG18 registra NOT NULL como constraint 'n'
  IF v_reg IS NOT NULL THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: fotos tem constraints não previstas: %', v_reg;
  END IF;

  -- ------------------------------------------------------------------
  -- 4. Índice único uq_fotos_user (user_id), válido
  -- ------------------------------------------------------------------
  IF to_regclass(quote_ident(v_schema) || '.uq_fotos_user') IS NULL THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: índice uq_fotos_user ausente';
  END IF;
  SELECT i.indisunique AND i.indisvalid AND i.indnatts = 1 AND i.indpred IS NULL
         AND i.indexprs IS NULL
         AND i.indrelid = 'fotos'::regclass
         AND a.attname = 'user_id'
         AND am.amname = 'btree'
    INTO v_reg
    FROM pg_class ic
    JOIN pg_index i ON i.indexrelid = ic.oid
    JOIN pg_am am ON am.oid = ic.relam
    LEFT JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
   WHERE ic.oid = to_regclass(quote_ident(v_schema) || '.uq_fotos_user');
  IF v_reg IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: índice uq_fotos_user divergente: %',
      pg_get_indexdef(to_regclass(quote_ident(v_schema) || '.uq_fotos_user'));
  END IF;

  -- ------------------------------------------------------------------
  -- 5. Função e trigger das medidas
  -- ------------------------------------------------------------------
  SELECT p.prosrc, l.lanname, p.prorettype = 'trigger'::regtype AS ret_trigger
    INTO r
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
   WHERE n.nspname = v_schema AND p.proname = 'fn_aluno_medidas_atualizadas' AND p.pronargs = 0;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: função fn_aluno_medidas_atualizadas() ausente';
  END IF;
  -- corpo comparado sem diferenças de espaço/quebra de linha (CRLF x LF)
  IF r.lanname <> 'plpgsql' OR NOT r.ret_trigger
     OR btrim(regexp_replace(r.prosrc, '\s+', ' ', 'g')) <>
        'BEGIN IF (NEW.altura IS DISTINCT FROM OLD.altura OR NEW.peso IS DISTINCT FROM OLD.peso) AND NEW.medidas_atualizadas_em IS NOT DISTINCT FROM OLD.medidas_atualizadas_em THEN NEW.medidas_atualizadas_em := now(); END IF; IF NEW.medidas_atualizadas_em > now() THEN RAISE EXCEPTION ''Data das medidas no futuro'' USING ERRCODE = ''check_violation'', CONSTRAINT = ''ck_aluno_medidas_data''; END IF; RETURN NEW; END' THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: função fn_aluno_medidas_atualizadas() divergente da 0008';
  END IF;

  SELECT replace(pg_get_triggerdef(t.oid), quote_ident(v_schema) || '.', '') AS def, t.tgenabled
    INTO r
    FROM pg_trigger t
   WHERE t.tgrelid = 'aluno_profile'::regclass AND t.tgname = 'trg_aluno_medidas_atualizadas';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: trigger trg_aluno_medidas_atualizadas ausente';
  END IF;
  IF r.def <> 'CREATE TRIGGER trg_aluno_medidas_atualizadas BEFORE UPDATE OF altura, peso, medidas_atualizadas_em ON aluno_profile FOR EACH ROW EXECUTE FUNCTION fn_aluno_medidas_atualizadas()' THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: trigger divergente: %', r.def;
  END IF;
  IF r.tgenabled = 'D' THEN
    RAISE EXCEPTION 'ADOÇÃO 0008: trigger trg_aluno_medidas_atualizadas está DESABILITADO';
  END IF;

  -- ------------------------------------------------------------------
  -- 6. Tudo confere: registra a 0008 como aplicada
  -- ------------------------------------------------------------------
  INSERT INTO schema_migrations (name, checksum) VALUES (c_nome, c_checksum);
  RAISE NOTICE 'ADOÇÃO 0008: estrutura conferida; % registrada (checksum %)', c_nome, c_checksum;
END
$adocao$;

COMMIT;
