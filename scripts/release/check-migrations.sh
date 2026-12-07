#!/usr/bin/env bash
# ADR-0020: o pipeline aplica a migration antes do código novo chegar; durante
# esse intervalo o código anterior roda com o banco novo. Por isso migrations
# precisam ser aditivas. Este script recusa, nas migrations novas ou alteradas
# desde <base>, comandos que quebram o código anterior. Remover ou renomear vai
# em dois PRs (o código para de usar; depois a migration remove), ou com o
# rótulo migration-destrutiva aprovado pelo proprietário.
#
# Uso: check-migrations.sh <base-ref>
set -euo pipefail

BASE="$1"
files="$(git diff --name-only --diff-filter=AM "${BASE}...HEAD" -- 'apps/api/prisma/migrations/*/migration.sql')"
if [ -z "${files}" ]; then
  echo "Nenhuma migration nova."
  exit 0
fi

pattern='DROP[[:space:]]+(TABLE|COLUMN|TYPE|SCHEMA|VIEW)|RENAME[[:space:]]+(TO|COLUMN|CONSTRAINT|VALUE)|ALTER[[:space:]]+COLUMN[^;]*[[:space:]]TYPE[[:space:]]|SET[[:space:]]+NOT[[:space:]]+NULL|ADD[[:space:]]+COLUMN[^;]*NOT[[:space:]]+NULL|TRUNCATE[[:space:]]|DELETE[[:space:]]+FROM'
problems=0
while read -r file; do
  echo "Conferindo ${file}"
  # Ignora comentários e aceita NOT NULL com DEFAULT na mesma linha.
  hits="$(grep -nEi "${pattern}" "${file}" | grep -vE '^[0-9]+:[[:space:]]*--' |
    grep -viE 'ADD[[:space:]]+COLUMN[^;]*NOT[[:space:]]+NULL[^;]*DEFAULT|ADD[[:space:]]+COLUMN[^;]*DEFAULT[^;]*NOT[[:space:]]+NULL' || true)"
  if [ -n "${hits}" ]; then
    problems=1
    while read -r hit; do
      echo "::error file=${file},line=${hit%%:*}::Comando não aditivo: ${hit#*:}"
    done <<<"${hits}"
  fi
done <<<"${files}"

if [ "${problems}" -eq 1 ]; then
  echo "Migration não aditiva. Divida em dois PRs ou peça ao proprietário o rótulo migration-destrutiva."
  exit 1
fi
echo "Migrations aditivas."
