// Busca alimentos en USDA FoodData Central (SR Legacy, dominio público) y enseña candidatos
// con proteína y azúcares por 100 g. Sirve para completar datos/nutricion/alimentos.json a mano.
// Uso: node scripts/usda-buscar.mjs "sweet potato baked" "cottage cheese 2%" ...
// Usa la clave pública DEMO_KEY de api.data.gov (límite: unas 30 consultas por hora).
const CLAVE = process.env.USDA_API_KEY || 'DEMO_KEY';
const consultas = process.argv.slice(2);
if (!consultas.length) { console.log('Uso: node scripts/usda-buscar.mjs "<alimento en inglés>" ...'); process.exit(0); }

// «--detalle 173944 168191»: medidas caseras (gramos por taza, cucharada, unidad) de esos alimentos.
if (consultas[0] === '--detalle') {
  for (const id of consultas.slice(1)) {
    const r = await fetch(`https://api.nal.usda.gov/fdc/v1/food/${id}?api_key=${CLAVE}`);
    if (!r.ok) { console.log(`\n## ${id}\n  error ${r.status}`); continue; }
    const f = await r.json();
    console.log(`\n## ${id} | ${f.description}`);
    for (const p of f.foodPortions ?? []) console.log(`  ${p.amount ?? ''} ${p.modifier ?? p.portionDescription ?? ''} = ${p.gramWeight} g`);
  }
  process.exit(0);
}

for (const q of consultas) {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${CLAVE}&dataType=SR%20Legacy&pageSize=4&query=${encodeURIComponent(q)}`;
  const r = await fetch(url);
  if (!r.ok) { console.log(`\n## ${q}\n  error ${r.status}`); continue; }
  const { foods = [] } = await r.json();
  console.log(`\n## ${q}`);
  for (const f of foods) {
    const n = Object.fromEntries((f.foodNutrients ?? []).map(x => [x.nutrientNumber, x.value]));
    const medidas = (f.foodMeasures ?? []).slice(0, 4).map(m => `${m.disseminationText}=${m.gramWeight}g`).join('; ');
    console.log(`  ${f.fdcId} | ${f.description} | prot ${n['203'] ?? '?'} | azúc ${n['269'] ?? '?'} | ${medidas}`);
  }
}
