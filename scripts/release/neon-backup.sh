#!/usr/bin/env bash
# ADR-0020: backup antes da migration, como uma branch do Neon criada a partir
# da branch do ambiente (cópia instantânea do banco naquele momento). Depois
# poda os backups do pipeline, mantendo os KEEP mais recentes. Backups manuais
# (outros nomes, como backup-antes-*) nunca são tocados.
#
# Variáveis: NEON_API_KEY, NEON_PROJECT_ID, NEON_BRANCH (nome da branch do
# ambiente), BACKUP_PREFIX (ex.: backup-producao), RELEASE_SHA, KEEP (padrão 3).
set -euo pipefail

: "${NEON_API_KEY:?NEON_API_KEY não definido}"
: "${NEON_PROJECT_ID:?NEON_PROJECT_ID não definido}"
: "${NEON_BRANCH:?NEON_BRANCH não definido}"
: "${BACKUP_PREFIX:?BACKUP_PREFIX não definido}"
KEEP="${KEEP:-3}"
SHA="${RELEASE_SHA:-manual}"
BASE="${NEON_API_BASE:-https://console.neon.tech/api/v2}/projects/${NEON_PROJECT_ID}"

api() {
  curl -fsS --retry 3 --retry-delay 5 \
    -H "Authorization: Bearer ${NEON_API_KEY}" \
    -H 'Accept: application/json' -H 'Content-Type: application/json' "$@"
}

parent_id="$(api "${BASE}/branches" |
  jq -r --arg name "${NEON_BRANCH}" '.branches[] | select(.name == $name) | .id')"
if [ -z "${parent_id}" ]; then
  echo "::error::Branch \"${NEON_BRANCH}\" não encontrada no projeto do Neon."
  exit 1
fi

name="${BACKUP_PREFIX}-$(date -u +%Y%m%d-%H%M%S)-${SHA:0:7}"
body="$(jq -n --arg parent "${parent_id}" --arg name "${name}" \
  '{branch: {parent_id: $parent, name: $name}}')"

# O Neon recusa criar branch enquanto outra operação roda no projeto
# (HTTP 423). Tenta de novo algumas vezes antes de desistir.
for attempt in 1 2 3 4 5 6; do
  if api -X POST "${BASE}/branches" -d "${body}" >/dev/null; then
    echo "Backup criado no Neon: ${name}"
    break
  fi
  if [ "${attempt}" -eq 6 ]; then
    echo "::error::Não foi possível criar o backup ${name} no Neon."
    exit 1
  fi
  sleep 10
done

api "${BASE}/branches" |
  jq -r --arg prefix "${BACKUP_PREFIX}-" --argjson keep "${KEEP}" '
    [.branches[] | select(.name | startswith($prefix))]
    | sort_by(.created_at) | reverse | .[$keep:][] | "\(.id) \(.name)"' |
  while read -r id old_name; do
    api -X DELETE "${BASE}/branches/${id}" >/dev/null
    echo "Backup antigo removido: ${old_name}"
  done
