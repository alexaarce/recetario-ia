// Cuando config/app.json trae categorías de despensa nuevas, reparte entre ellas lo que estaba en «Despensa seca»
// u «Otros». Lo que se puso en otra categoría no se toca. Antes guarda cómo estaba en datos/copias/.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import { enDatos, escribir, escribirArchivo, leer } from './almacen.ts';
import { conBloqueo } from './bloqueo.ts';
import { carpetaCopias } from './copias.ts';
import { reconocer } from './ingredientes.ts';
import { diaLocal } from './raciones.ts';

const SE_REPARTEN = ['Despensa seca', 'Otros'];
type ConCategoria = { nombre: string; categoria: string };

/** Devuelve cuántos productos cambiaron de categoría, o `null` si no había nada que hacer. */
export function ponerCategoriasNuevas(): number | null {
  return conBloqueo(() => {
    const archivoDespensa = enDatos('despensa.json');
    const despensa = leer<{ categorias: string[]; productos: ConCategoria[] } | null>(archivoDespensa, null);
    if (!despensa) return null;
    const nuevas = config.despensa.categorias.filter(c => !despensa.categorias.includes(c));
    if (!nuevas.length) return null;

    const antes = path.join(carpetaCopias(), `antes-categorias-${diaLocal(new Date().toISOString())}`);
    for (const f of ['despensa.json', 'compra.json']) {
      if (existsSync(enDatos(f))) escribirArchivo(path.join(antes, f), readFileSync(enDatos(f)));
    }

    const mover = (x: ConCategoria) => {
      if (!SE_REPARTEN.includes(x.categoria)) return false;
      const c = reconocer(x.nombre).categoria;
      if (!nuevas.includes(c)) return false;
      x.categoria = c;
      return true;
    };
    const compra = leer<{ items: ConCategoria[] } | null>(enDatos('compra.json'), null);
    if (compra) { compra.items.forEach(mover); escribir(enDatos('compra.json'), compra); }
    const movidos = despensa.productos.filter(mover).length;
    despensa.categorias = [...config.despensa.categorias, ...despensa.categorias.filter(c => !config.despensa.categorias.includes(c))];
    escribir(archivoDespensa, despensa); // lo último: es lo que marca que ya está hecho
    return movidos;
  });
}
