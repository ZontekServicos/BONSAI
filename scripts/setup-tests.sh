#!/usr/bin/env bash
# Sobe um PostgreSQL efêmero (banco bonsai_test) e roda a suíte de testes.
# Nunca toca no banco do Railway: só aceita TEST_DATABASE_URL apontando para
# localhost/127.0.0.1 e banco bonsai_test.
#
# Uso:
#   bash scripts/setup-tests.sh            # sobe o banco, instala deps e roda os testes
#   bash scripts/setup-tests.sh --so-banco # só sobe o banco e imprime TEST_DATABASE_URL
#
# Estratégia (a primeira que funcionar):
#   1. TEST_DATABASE_URL já definida (ex.: serviço postgres do CI) → usa ela.
#   2. Docker disponível → container postgres:18 descartável na porta 54329.
#   3. Binários do PostgreSQL (initdb/pg_ctl) no PATH ou em /usr/lib/postgresql/*/bin
#      → cluster temporário em diretório próprio, porta 54329, auth trust só local.
#      Se faltarem e houver apt-get com root, instala postgresql + contrib.
#
# Não é preciso rodar migrações: o beforeAll de apps/api/test/integration.test.ts
# cria um schema aleatório dentro de bonsai_test, aplica schema.sql + todas as
# migrações (0002…0011) e apaga o schema no fim. Precisa das extensões citext e
# pgcrypto (pacote contrib), que a suíte cria sozinha.
set -euo pipefail

PORTA="${PG_TEST_PORT:-54329}"
SO_BANCO=false
[[ "${1:-}" == "--so-banco" ]] && SO_BANCO=true
cd "$(dirname "$0")/.."

log() { printf '\n==> %s\n' "$*"; }

checar_url() {
  local u="$1"
  if [[ ! "$u" =~ @(localhost|127\.0\.0\.1)(:[0-9]+)?/bonsai_test(\?|$) ]]; then
    echo "TEST_DATABASE_URL precisa ser local e apontar para o banco bonsai_test: $u" >&2
    exit 1
  fi
}

esperar_pronto() {
  for _ in $(seq 1 60); do
    if node -e '
      const pg = require("pg");
      const c = new pg.Client({ connectionString: process.argv[1] });
      c.connect().then(() => c.end()).then(() => process.exit(0), () => process.exit(1));
    ' "$1" 2>/dev/null; then return 0; fi
    sleep 1
  done
  echo "PostgreSQL não respondeu em 60s" >&2
  exit 1
}

achar_bin() {
  if command -v initdb >/dev/null 2>&1; then dirname "$(command -v initdb)"; return; fi
  local d
  d="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n1 || true)"
  [[ -n "$d" && -x "$d/initdb" ]] && echo "$d"
}

if [[ ! -d node_modules ]]; then
  log "Instalando dependências (pnpm install --frozen-lockfile)"
  if command -v pnpm >/dev/null 2>&1; then pnpm install --frozen-lockfile
  else npx --yes pnpm@10.34.3 install --frozen-lockfile; fi
fi

if [[ -n "${TEST_DATABASE_URL:-}" ]]; then
  log "Usando TEST_DATABASE_URL já definida"
  checar_url "$TEST_DATABASE_URL"
elif command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  log "Subindo postgres:18 em Docker (porta $PORTA)"
  docker rm -f bonsai-test-pg >/dev/null 2>&1 || true
  docker run -d --rm --name bonsai-test-pg -p "127.0.0.1:$PORTA:5432" \
    -e POSTGRES_DB=bonsai_test -e POSTGRES_USER=bonsai_test \
    -e POSTGRES_PASSWORD=test-only-password postgres:18 >/dev/null
  export TEST_DATABASE_URL="postgresql://bonsai_test:test-only-password@127.0.0.1:$PORTA/bonsai_test"
  echo "Para parar: docker rm -f bonsai-test-pg"
else
  BIN="$(achar_bin || true)"
  if [[ -z "$BIN" ]] && command -v apt-get >/dev/null 2>&1 && [[ "$(id -u)" == 0 ]]; then
    log "Instalando PostgreSQL via apt-get"
    apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql postgresql-contrib >/dev/null
    BIN="$(achar_bin || true)"
  fi
  if [[ -z "$BIN" ]]; then
    echo "Sem Docker e sem PostgreSQL instalado. Instale o PostgreSQL 16+ (com contrib)" >&2
    echo "ou defina TEST_DATABASE_URL para um Postgres local com o banco bonsai_test." >&2
    exit 1
  fi
  DADOS="${PG_TEST_DIR:-$(mktemp -d /tmp/bonsai-test-pg.XXXXXX)}"
  # initdb/postgres recusam rodar como root: usa o usuário postgres (ou cria um).
  COMO=()
  if [[ "$(id -u)" == 0 ]]; then
    id postgres >/dev/null 2>&1 || useradd -r -M postgres
    chown -R postgres "$DADOS"
    COMO=(runuser -u postgres --)
  fi
  log "Criando cluster temporário em $DADOS (porta $PORTA, $BIN)"
  ${COMO[@]+"${COMO[@]}"} "$BIN/initdb" -D "$DADOS/data" -U postgres -A trust -E UTF8 --locale=C --no-sync >/dev/null
  ${COMO[@]+"${COMO[@]}"} "$BIN/pg_ctl" -D "$DADOS/data" -l "$DADOS/log.txt" -w \
    -o "-p $PORTA -c unix_socket_directories= -c listen_addresses=127.0.0.1 -c fsync=off" start >/dev/null
  ${COMO[@]+"${COMO[@]}"} "$BIN/createdb" -h 127.0.0.1 -p "$PORTA" -U postgres bonsai_test
  export TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:$PORTA/bonsai_test"
  echo "Para parar: ${COMO[*]} $BIN/pg_ctl -D $DADOS/data stop && rm -rf $DADOS"
fi

esperar_pronto "$TEST_DATABASE_URL"
log "Banco pronto"
echo "export TEST_DATABASE_URL=$TEST_DATABASE_URL"
$SO_BANCO && exit 0

# A suíte também confere a entrega do React compilado (dist/), então builda antes.
log "Build (API + web)"
npm run build

log "Rodando os testes (npx vitest run)"
npx vitest run
