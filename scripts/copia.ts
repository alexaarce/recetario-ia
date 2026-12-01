// Hace la copia del día de los datos (datos/copias/), si aún no existe. La app ya la hace sola al arrancar y
// en el primer guardado; esta orden queda lista para una tarea programada, con la app apagada.
// Uso: node scripts/copia.ts
import { copiarDelDia } from '../src/copias.ts';

const r = copiarDelDia();
console.log(r.estado === 'hecha' ? `Copia hecha: ${r.carpeta} (${r.archivos} archivos).`
  : r.estado === 'ya_estaba' ? `La copia de hoy ya estaba: ${r.carpeta}.`
    : 'No hay datos que copiar todavía.');
