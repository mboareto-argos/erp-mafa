// Confere, depois do `next build`, que a credencial de canal não foi parar
// em nenhum arquivo enviado ao navegador (.next/static). No CI, o build roda
// com uma credencial falsa conhecida (STOREFRONT_API_CREDENTIAL) e este
// script procura por ela.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const credential = process.env.STOREFRONT_API_CREDENTIAL;
if (!credential) {
  console.error('Defina STOREFRONT_API_CREDENTIAL (valor falso) para a checagem.');
  process.exit(1);
}

const root = new URL('../.next/static', import.meta.url).pathname;
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const leaks = walk(root).filter((path) => {
  const content = readFileSync(path, 'latin1');
  return content.includes(credential) || content.includes('STOREFRONT_API_CREDENTIAL');
});

if (leaks.length) {
  console.error('Credencial encontrada no bundle do navegador:', leaks);
  process.exit(1);
}
console.log(`Bundle do navegador sem a credencial (${walk(root).length} arquivos conferidos).`);
