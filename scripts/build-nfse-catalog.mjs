/**
 * Gera o catálogo de serviços da NFS-e Nacional a partir da planilha oficial
 * "ANEXO_B-NBS2-LISTA_SERVICO_NACIONAL-SNNFSe" publicada em
 * https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual
 *
 * Uso (quando o governo publicar uma versão nova):
 *   node scripts/build-nfse-catalog.mjs caminho/para/anexo_b.xlsx "v1.01-20260122"
 *
 * Saída: src/lib/fiscal/catalog/nfse-services.json e nbs.json
 */

import fs from "fs";
import path from "path";
import XLSX from "xlsx";

const [, , input, version = "desconhecida"] = process.argv;
if (!input) {
  console.error("Informe o caminho da planilha do Anexo B.");
  process.exit(1);
}

const clean = (v) =>
  String(v ?? "")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();

const wb = XLSX.readFile(input);
const findSheet = (re) => {
  const name = wb.SheetNames.find((n) => re.test(n));
  if (!name) throw new Error(`Aba não encontrada (${re}). Abas: ${wb.SheetNames.join(", ")}`);
  return XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false });
};

// ---------------------------------------------------------------------------
// Lista de serviços nacional: [código, item, subitem, desdobro, descrição]
// Linhas sem código são títulos (item ou subitem); as com código são selecionáveis.
// ---------------------------------------------------------------------------
const serviceRows = findSheet(/LISTA\.?SERV/i).slice(1);
const itemTitles = new Map();
const subitemTitles = new Map();
const services = [];

for (const row of serviceRows) {
  const [rawCode, rawItem, rawSub, rawDesd, rawDesc] = row;
  const item = Number(clean(rawItem));
  const sub = Number(clean(rawSub));
  const desd = Number(clean(rawDesd));
  const desc = clean(rawDesc);
  if (!item || !desc) continue;

  if (!sub) {
    itemTitles.set(item, desc);
    continue;
  }
  const lc116 = `${String(item).padStart(2, "0")}.${String(sub).padStart(2, "0")}`;
  if (!desd) {
    subitemTitles.set(lc116, desc);
    continue;
  }
  const code = clean(rawCode).replace(/\D/g, "").padStart(6, "0");
  if (!/^\d{6}$/.test(code)) continue;

  services.push({
    code, // cTribNac
    lc116, // item.subitem da LC 116
    description: desc,
    group: itemTitles.get(item) || "",
    // Quando o subitem tem mais de um desdobro, o título do subitem ajuda a diferenciar
    subitem: subitemTitles.get(lc116) || "",
  });
}

// ---------------------------------------------------------------------------
// NBS: só os códigos completos (9 dígitos, formato 1.0101.11.00) são aceitos em cNBS.
// ---------------------------------------------------------------------------
const nbsRows = findSheet(/NBS/i).slice(1);
const nbsTitles = new Map();
const nbs = [];
for (const [rawCode, rawDesc] of nbsRows) {
  const formatted = clean(rawCode);
  const desc = clean(rawDesc);
  if (!formatted || !desc) continue;
  const digits = formatted.replace(/\D/g, "");
  if (/^\d\.\d{4}\.\d{2}\.\d{2}$/.test(formatted) && digits.length === 9) {
    // Título da posição (5 primeiros dígitos, ex.: 1.0101) como contexto
    nbs.push({ code: digits, formatted, description: desc, group: nbsTitles.get(digits.slice(0, 5)) || "" });
  } else if (digits.length === 5 && !nbsTitles.has(digits)) {
    // Título da posição: vem como "10101", "10,101" (formatação numérica do Excel) ou "1.0101"
    nbsTitles.set(digits, desc);
  }
}

const outDir = path.join(process.cwd(), "src", "lib", "fiscal", "catalog");
fs.mkdirSync(outDir, { recursive: true });
const meta = { source: "ANEXO_B-NBS2-LISTA_SERVICO_NACIONAL-SNNFSe", version, generatedAt: new Date().toISOString().slice(0, 10) };
fs.writeFileSync(path.join(outDir, "nfse-services.json"), JSON.stringify({ ...meta, items: services }));
fs.writeFileSync(path.join(outDir, "nbs.json"), JSON.stringify({ ...meta, items: nbs }));

console.log(`Serviços (cTribNac): ${services.length} | NBS: ${nbs.length} | versão ${version}`);
