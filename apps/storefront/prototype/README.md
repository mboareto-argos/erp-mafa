# Protótipo V18 (referência)

Cópia do `src/` do protótipo navegável aprovado pelo proprietário (V18). Ela entrou na Fase 1
pelo ADR-0015, decisão 7.

- **Não** faz parte do build, do lint nem dos testes do site.
- Sem `dist`, prints, zips nem scripts de teste do protótipo.
- `src/data/catalog.js` vira a carga inicial do catálogo na Fase 2. Os dados marcados
  `origem: 'simulado'` precisam ser conferidos com o ERP antes.
- Os textos, o quiz, o rastro e as páginas servem de referência para reescrever os
  componentes do app. Nada aqui é importado diretamente.
