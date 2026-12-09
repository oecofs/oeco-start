/**
 * Gera a correlação Item LC 116 -> NBS / cIndOp / cClassTrib a partir do
 * "Anexo VIII - Tabela de Correlação" (seção RTC) do gov.br:
 * https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc
 *
 * O próprio governo marca o Anexo VIII como "trabalho inicial, em desenvolvimento":
 * usamos os dados apenas como SUGESTÃO na tela, nunca como validação.
 *
 * Uso:
 *   node scripts/build-nfse-correlation.mjs caminho/para/anexo_viii.xlsx "v1.02.00-20261026"
 *
 * Saída: src/lib/fiscal/catalog/correlation.json
 */

import fs from "fs";
import path from "path";
import XLSX from "xlsx";

const [, , input, version = "desconhecida"] = process.argv;
if (!input) {
  console.error("Informe o caminho da planilha do Anexo VIII.");
  process.exit(1);
}

const clean = (v) =>
  String(v ?? "")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();

const wb = XLSX.readFile(input);
const sheetName = wb.SheetNames.find((n) => /geral/i.test(n)) || wb.SheetNames[0];
const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: false });

// Localiza as colunas pelo cabeçalho (a ordem pode mudar entre versões)
const header = rows[0].map((h) => clean(h).toUpperCase());
const col = (re) => {
  const i = header.findIndex((h) => re.test(h));
  if (i < 0) throw new Error(`Coluna não encontrada: ${re}. Cabeçalho: ${header.join(" | ")}`);
  return i;
};
const C = {
  item: col(/^ITEM/),
  nbs: col(/^NBS$/),
  indOp: col(/^INDOP/),
  local: col(/INCID/),
  cClass: col(/^CCLASSTRIB/),
  cClassName: col(/NOME CCLASSTRIB/),
};

const items = {};
let current = null;
const pushUnique = (arr, value, key = (x) => x) => {
  if (!arr.some((x) => key(x) === key(value))) arr.push(value);
};

for (const row of rows.slice(1)) {
  const item = clean(row[C.item]);
  if (/^\d{2}\.\d{2}$/.test(item)) {
    current = items[item] ||= { nbs: [], indOp: [], cClassTrib: [] };
  }
  if (!current) continue;

  const nbs = clean(row[C.nbs]).replace(/\D/g, "");
  if (nbs.length === 9) pushUnique(current.nbs, nbs);

  const indOp = clean(row[C.indOp]).replace(/\D/g, "");
  if (indOp.length === 6) pushUnique(current.indOp, { code: indOp, local: clean(row[C.local]) }, (x) => x.code);

  const cClass = clean(row[C.cClass]).replace(/\D/g, "");
  if (cClass.length === 6) {
    pushUnique(current.cClassTrib, { code: cClass, name: clean(row[C.cClassName]) }, (x) => x.code);
  }
}

const outDir = path.join(process.cwd(), "src", "lib", "fiscal", "catalog");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, "correlation.json"),
  JSON.stringify({
    source: "ANEXO_VIII-Tabela de Correlação (RTC)",
    version,
    generatedAt: new Date().toISOString().slice(0, 10),
    items,
  })
);

const total = Object.keys(items).length;
const withNbs = Object.values(items).filter((x) => x.nbs.length).length;
console.log(`Itens LC 116: ${total} | com NBS: ${withNbs} | versão ${version}`);
