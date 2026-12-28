// Pastas gerais, que guardam muito mais do que um projeto. Publicar uma delas exporia arquivos pessoais.
const path = require('path');

const clean = p => path.resolve(p).toLowerCase();
// places: Área de Trabalho, Documentos, pasta do usuário e outras. Vale para elas e para tudo que as contém, até C:\\.
function isBroad(dir, places) {
  const d = clean(dir);
  return places.filter(Boolean).some(p => { const r = path.relative(d, clean(p)); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); });
}

module.exports = { isBroad };
