#!/usr/bin/env bash
# ADR-0020: espera os deploys do Vercel de um commit terminarem, pelas
# deployments que o Vercel registra no GitHub. Falha se algum deu erro.
# Projeto sem mudança é pulado pelo Vercel e não cria deployment: se nenhuma
# aparecer no prazo, segue com um aviso.
#
# Uso: wait-vercel.sh <sha> <Preview|Production>
# Variáveis: GH_TOKEN, GITHUB_REPOSITORY.
set -euo pipefail

SHA="$1"
KIND="$2"
APPEAR_TIMEOUT="${APPEAR_TIMEOUT:-240}"
SETTLE="${SETTLE:-60}"
TIMEOUT="${TIMEOUT:-1500}"
INTERVAL="${INTERVAL:-15}"

start="$(date +%s)"
first_seen=""
while true; do
  now="$(date +%s)"
  elapsed=$((now - start))
  ids="$(gh api "repos/${GITHUB_REPOSITORY}/deployments?sha=${SHA}&per_page=100" \
    --jq ".[] | select(.environment | startswith(\"${KIND} \")) | \"\(.id)|\(.environment)\"")"

  if [ -z "${ids}" ]; then
    if [ "${elapsed}" -ge "${APPEAR_TIMEOUT}" ]; then
      echo "::warning::Nenhum deploy ${KIND} do Vercel para ${SHA:0:7} (projetos sem mudança são pulados)."
      exit 0
    fi
    sleep "${INTERVAL}"
    continue
  fi
  [ -n "${first_seen}" ] || first_seen="${now}"

  pending=0
  failed=0
  while IFS='|' read -r id env; do
    state="$(gh api "repos/${GITHUB_REPOSITORY}/deployments/${id}/statuses?per_page=1" --jq '.[0].state // "pending"')"
    echo "  ${env}: ${state}"
    case "${state}" in
      success | inactive) ;;
      failure | error) failed=1 ;;
      *) pending=1 ;;
    esac
  done <<<"${ids}"

  if [ "${failed}" -eq 1 ]; then
    echo "::error::Deploy ${KIND} do Vercel falhou para ${SHA:0:7}."
    exit 1
  fi
  # Espera um pouco depois do primeiro deploy aparecer: os projetos não
  # registram todos ao mesmo tempo.
  if [ "${pending}" -eq 0 ] && [ $((now - first_seen)) -ge "${SETTLE}" ]; then
    echo "Deploys ${KIND} concluídos para ${SHA:0:7}."
    exit 0
  fi
  if [ "${elapsed}" -ge "${TIMEOUT}" ]; then
    echo "::error::Deploys ${KIND} do Vercel não terminaram em ${TIMEOUT}s."
    exit 1
  fi
  sleep "${INTERVAL}"
done
