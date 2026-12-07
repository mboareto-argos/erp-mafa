#!/usr/bin/env bash
# ADR-0020: confere o /api/diagnostico do site depois do deploy: a loja precisa
# alcançar a API do ERP e o banco ({"erp":"ok","banco":"ok"}).
# Variáveis: DIAGNOSTICO_URL (sem ela, só avisa e segue) e, opcional,
# VERCEL_BYPASS_SECRET para ambientes com proteção de deploy do Vercel.
set -euo pipefail

if [ -z "${DIAGNOSTICO_URL:-}" ]; then
  echo "::warning::DIAGNOSTICO_URL não configurado neste environment; diagnóstico pulado."
  exit 0
fi

headers=(-H 'Accept: application/json')
if [ -n "${VERCEL_BYPASS_SECRET:-}" ]; then
  headers+=(-H "x-vercel-protection-bypass: ${VERCEL_BYPASS_SECRET}")
fi

body=""
for attempt in 1 2 3 4 5 6; do
  body="$(curl -sS --max-time 30 "${headers[@]}" "${DIAGNOSTICO_URL}" || true)"
  if jq -e '.erp == "ok" and .banco == "ok"' >/dev/null 2>&1 <<<"${body}"; then
    echo "Diagnóstico ok: $(jq -c '{erp, banco}' <<<"${body}")"
    exit 0
  fi
  echo "Tentativa ${attempt}: $(jq -c '{erp, banco}' 2>/dev/null <<<"${body}" || echo 'resposta inválida')"
  sleep 15
done
echo "::error::Diagnóstico do site não ficou ok depois do deploy."
exit 1
