// Carga a mano las recetas de ejemplo (data/ejemplo/recetas.json) en datos/.
// La app ya lo hace sola en el primer arranque; esto sirve para volver a ponerlas si las borraste.
// Uso: npm run ejemplo        (solo si no hay recetas)
//      npm run ejemplo -- --forzar   (añade las que falten aunque haya otras)
import { cargarEjemploSiHaceFalta } from '../src/ejemplo.ts';

const n = cargarEjemploSiHaceFalta(process.argv.includes('--forzar'));
console.log(n ? `${n} recetas de ejemplo cargadas en datos/recetas.` : 'No se cargó nada: ya hay recetas (usa --forzar para añadir las que falten).');
