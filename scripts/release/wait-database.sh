#!/usr/bin/env bash
# Espera o banco aceitar conexão antes das migrations. No Neon o banco dorme
# sem uso (ADR-0026) e o Prisma desiste em 5 s (P1001). Só a conexão é tentada
# de novo; a migration nunca é repetida.
# Variáveis: DATABASE_URL e, opcionais, ATTEMPTS, CONNECT_TIMEOUT e RETRY_DELAY.
# A mensagem do psql não vai inteira para o log: com uma URL malformada ela
# pode trazer um pedaço da senha.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL não configurado}"
attempts="${ATTEMPTS:-6}"
delay="${RETRY_DELAY:-5}"
export PGCONNECT_TIMEOUT="${CONNECT_TIMEOUT:-15}"

# Parâmetros que só o Prisma entende; o psql recusa a URL com eles. O
# connect_timeout da URL sai para valer o daqui.
url="$(printf '%s' "$DATABASE_URL" | sed -E ':a
s/([?&])(schema|pgbouncer|connection_limit|pool_timeout|connect_timeout|socket_timeout)=[^&]*(&|$)/\1/
ta
s/[?&]$//')"

for ((attempt = 1; attempt <= attempts; attempt++)); do
  if error="$(psql "$url" -X -q -w -At -c 'select 1' 2>&1 >/dev/null)"; then
    echo "Banco respondeu na tentativa ${attempt}."
    exit 0
  fi
  if grep -qiE 'authentication failed|no password supplied' <<<"$error"; then
    echo "::error::O banco recusou o usuário ou a senha. Confira o secret da URL do banco."
    exit 1
  fi
  if grep -qiE 'invalid (URI|port|integer value|connection option|sslmode)' <<<"$error"; then
    echo "::error::A URL do banco está malformada. Confira o secret da URL do banco."
    exit 1
  fi
  reason="$(grep -oiE 'timeout expired|connection refused|could not translate host name|closed the connection|starting up|quota|does not exist' <<<"$error" | head -1 || true)"
  echo "Tentativa ${attempt} de ${attempts}: sem conexão (${reason:-motivo não identificado})."
  if ((attempt < attempts)); then sleep "$delay"; fi
done
echo "::error::O banco não respondeu depois de ${attempts} tentativas. Nada foi publicado neste ambiente; veja o runbook, \"Banco do site não respondeu\"."
exit 1
