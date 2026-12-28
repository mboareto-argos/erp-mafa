#!/usr/bin/env bash
# ADR-0020: backup antes da migration, como uma branch do Neon criada a partir
# da branch do ambiente (cópia instantânea do banco naquele momento).
#
# Só cria o backup quando há migration para aplicar (ADR-0026). Com
# CREATE=false, apenas poda.
#
# A poda roda antes (deixa os KEEP mais recentes, para não esbarrar no limite
# de branches do Neon) e depois de criar (KEEP contando o novo). Assim o último
# backup só sai quando o novo já existe. Backups manuais (outros nomes, como
# backup-antes-*) nunca são tocados.
#
# Variáveis: NEON_API_KEY, NEON_PROJECT_ID, NEON_BRANCH (nome da branch do
# ambiente), BACKUP_PREFIX (ex.: backup-producao), RELEASE_SHA, KEEP (padrão 1),
# CREATE (padrão true).
set -euo pipefail

: "${NEON_API_KEY:?NEON_API_KEY não definido}"
: "${NEON_PROJECT_ID:?NEON_PROJECT_ID não definido}"
: "${NEON_BRANCH:?NEON_BRANCH não definido}"
: "${BACKUP_PREFIX:?BACKUP_PREFIX não definido}"
KEEP="${KEEP:-1}"
if [ "${KEEP}" -lt 1 ]; then
  echo "::error::KEEP precisa ser pelo menos 1."
  exit 1
fi
SHA="${RELEASE_SHA:-manual}"
BASE="${NEON_API_BASE:-https://console.neon.tech/api/v2}/projects/${NEON_PROJECT_ID}"

api() {
  curl -fsS --retry 3 --retry-delay 5 \
    -H "Authorization: Bearer ${NEON_API_KEY}" \
    -H 'Accept: application/json' -H 'Content-Type: application/json' "$@"
}

branches="$(api "${BASE}/branches")"

parent_id="$(jq -r --arg name "${NEON_BRANCH}" \
  '.branches[] | select(.name == $name) | .id' <<<"${branches}")"
if [ -z "${parent_id}" ]; then
  echo "::error::Branch \"${NEON_BRANCH}\" não encontrada no projeto do Neon."
  exit 1
fi

# Remove os backups deste prefixo além dos KEEP mais recentes.
prune() {
  api "${BASE}/branches" |
    jq -r --arg prefix "${BACKUP_PREFIX}-" --argjson keep "${KEEP}" '
      [.branches[] | select(.name | startswith($prefix))]
      | sort_by(.created_at) | reverse | .[$keep:][] | "\(.id) \(.name)"' |
    while read -r id old_name; do
      # O Neon recusa (HTTP 423) enquanto outra operação roda no projeto.
      for attempt in 1 2 3 4 5 6; do
        if api -X DELETE "${BASE}/branches/${id}" >/dev/null; then
          echo "Backup antigo removido: ${old_name}"
          break
        fi
        if [ "${attempt}" -eq 6 ]; then
          echo "::warning::Não foi possível remover o backup antigo ${old_name}."
        else
          sleep "${RETRY_DELAY:-10}"
        fi
      done
    done
}

prune
if [ "${CREATE:-true}" = false ]; then
  echo "Nenhuma migration pendente: backup dispensado."
  exit 0
fi

name="${BACKUP_PREFIX}-$(date -u +%Y%m%d-%H%M%S)-${SHA:0:7}"
body="$(jq -n --arg parent "${parent_id}" --arg name "${name}" \
  '{branch: {parent_id: $parent, name: $name}}')"

# O Neon recusa criar branch enquanto outra operação roda no projeto (HTTP
# 423), inclusive logo depois da poda. Tenta de novo algumas vezes antes de
# desistir. Em erro, mostra a mensagem do Neon (sem dados sensíveis: a
# resposta só traz código e texto do erro).
response="$(mktemp)"
trap 'rm -f "${response}"' EXIT
for attempt in 1 2 3 4 5 6; do
  status="$(curl -sS -o "${response}" -w '%{http_code}' -X POST \
    -H "Authorization: Bearer ${NEON_API_KEY}" \
    -H 'Accept: application/json' -H 'Content-Type: application/json' \
    "${BASE}/branches" -d "${body}")" || status=000
  if [ "${status}" -ge 200 ] && [ "${status}" -lt 300 ]; then
    echo "Backup criado no Neon: ${name}"
    prune
    exit 0
  fi
  message="$(jq -r '.message // empty' "${response}" 2>/dev/null || true)"
  echo "Tentativa ${attempt}: o Neon respondeu HTTP ${status}${message:+: ${message}}"
  # Só 423 (operação em andamento) e falhas de rede/5xx valem nova tentativa.
  if [ "${status}" != 423 ] && [ "${status}" != 000 ] && [ "${status}" -lt 500 ]; then
    break
  fi
  [ "${attempt}" -lt 6 ] && sleep "${RETRY_DELAY:-10}"
done
echo "::error::Não foi possível criar o backup ${name} no Neon (HTTP ${status}${message:+: ${message}})."
exit 1
