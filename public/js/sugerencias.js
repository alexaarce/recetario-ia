// La receta de las fotos es la suya: las sugerencias de la IA van aparte y solo entran con un «Sí».
// Se usa en el navegador, en el servidor y en las pruebas. Sin dependencias.

const plano = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Posición del ingrediente con ese nombre (sin mirar acentos ni mayúsculas), o -1. */
export const posicion = (ingredientes, nombre) => (nombre ? ingredientes.findIndex(i => plano(i.nombre) === plano(nombre)) : -1);

/** ¿Se puede aplicar a esa receta? Una nota sola también vale (por ejemplo, un consejo de técnica). */
export function sugerenciaValida(s, ingredientes) {
  const esta = posicion(ingredientes, s.ingrediente) >= 0;
  if (s.tipo === 'quita') return esta;
  if (s.nuevo) return s.tipo === 'pone' || esta;
  return !!s.nota && (!s.ingrediente || esta);
}

// Avisos que dependen de los ingredientes: el ordenador los vuelve a calcular al guardar.
const DE_INGREDIENTES = /^(Ojo, lleva |Así no se puede guardar)/;

/**
 * La receta que se guarda: la copiada, más solo las sugerencias aceptadas (por su número).
 * Los pasos no se reescriben nunca: lo que haya que saber va a las notas.
 */
export function recetaFinal(borrador, aceptadas = borrador.aceptadas ?? []) {
  const r = borrador.receta;
  if (!borrador.sugerencias) return r; // «Con Claude»: no hay sugerencias aparte
  const originales = r.ingredientes;
  const cambiados = originales.map(i => ({ ...i }));
  const puestos = [];
  const notas = [...(r.notas ?? [])];
  const porQue = [...(r.por_que ?? [])];
  borrador.sugerencias.forEach((s, n) => {
    if (![...aceptadas].includes(n)) return;
    const p = posicion(originales, s.ingrediente);
    if (s.tipo === 'quita' && p >= 0) cambiados[p] = null;
    else if (s.nuevo && s.tipo === 'cambia' && p >= 0) cambiados[p] = { ...s.nuevo, grupo: originales[p].grupo };
    else if (s.nuevo && s.tipo === 'pone') puestos.push({ ...s.nuevo });
    if (s.nota) notas.push(s.nota);
    porQue.push(`Sugerencia aceptada · ${s.que}: ${s.porque}`);
  });
  return {
    ...r, ingredientes: [...cambiados.filter(Boolean), ...puestos], notas, por_que: porQue,
    avisos: (r.avisos ?? []).filter(a => !DE_INGREDIENTES.test(a)),
  };
}
