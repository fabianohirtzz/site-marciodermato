// CSV mínimo (RFC 4180): aspas duplas, "" como aspa escapada, vírgula e
// quebra de linha dentro de campo entre aspas. Sem dependências.
export function parseCsv(texto) {
  const rows = [];
  let row = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ',') { row.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      row.push(campo); rows.push(row); row = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || row.length) { row.push(campo); rows.push(row); }
  return rows;
}

/** Linhas como objetos pelo cabeçalho (espaços extras do cabeçalho removidos). */
export function comCabecalho(rows) {
  const cab = rows[0].map((h) => h.replace(/\s+/g, ' ').trim());
  return rows.slice(1).map((r) => Object.fromEntries(cab.map((h, i) => [h, r[i] ?? ''])));
}
