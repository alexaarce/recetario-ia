// Busca alimentos en los CSV de USDA SR Legacy descargados (fdc.nal.usda.gov, dominio público), sin límite de consultas.
// Enseña proteína y azúcares por 100 g y las medidas caseras (gramos por taza, cucharada, unidad).
// Uso: node scripts/usda-csv.mjs <carpeta de los csv> "palabras del alimento" ... | 168483 ...
import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';

const [carpeta, ...consultas] = process.argv.slice(2);
if (!carpeta || !consultas.length) { console.log('Uso: node scripts/usda-csv.mjs <carpeta csv> "alimento" | <fdc> ...'); process.exit(0); }

function campos(linea) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (q) { if (c === '"' && linea[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}
const leerCsv = f => readFileSync(path.join(carpeta, f), 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map(campos);

// food.csv: fdc_id, data_type, description, food_category_id, publication_date
const alimentos = new Map(leerCsv('food.csv').map(c => [c[0], c[2]]));
const elegidos = new Map();
for (const q of consultas) {
  if (/^\d+$/.test(q)) { elegidos.set(q, [q]); continue; }
  const palabras = q.toLowerCase().split(/\s+/);
  const ids = [...alimentos].filter(([, d]) => palabras.every(p => d.toLowerCase().includes(p))).map(([id]) => id).slice(0, 5);
  elegidos.set(q, ids);
}
const todos = new Set([...elegidos.values()].flat());

// food_nutrient.csv: id, fdc_id, nutrient_id, amount, ... (1003 proteína, 2000 azúcares totales)
const valores = new Map();
const rl = createInterface({ input: createReadStream(path.join(carpeta, 'food_nutrient.csv')) });
for await (const l of rl) {
  const c = campos(l);
  if (!todos.has(c[1]) || (c[2] !== '1003' && c[2] !== '2000')) continue;
  const v = valores.get(c[1]) ?? {};
  v[c[2] === '1003' ? 'proteina' : 'azucar'] = Number(c[3]);
  valores.set(c[1], v);
}

// food_portion.csv: id, fdc_id, seq_num, amount, measure_unit_id, portion_description, modifier, gram_weight, ...
const porciones = new Map();
for (const c of leerCsv('food_portion.csv')) {
  if (!todos.has(c[1])) continue;
  if (!porciones.has(c[1])) porciones.set(c[1], []);
  porciones.get(c[1]).push(`${c[3]} ${c[6] || c[5]} = ${c[7]} g`);
}

for (const [q, ids] of elegidos) {
  console.log(`\n## ${q}${ids.length ? '' : ' · sin resultados'}`);
  for (const id of ids) {
    const v = valores.get(id) ?? {};
    console.log(`  ${id} | ${alimentos.get(id)} | prot ${v.proteina ?? '?'} | azúc ${v.azucar ?? '?'} | ${(porciones.get(id) ?? []).join('; ')}`);
  }
}
