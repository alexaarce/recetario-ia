// Ayuda común de las pruebas: las cabeceras que lleva una acción desde la propia app en el PC (Origin y token CSRF).
const tokens = new Map<number, string>();

export async function cabecerasEscritura(puerto: number): Promise<Record<string, string>> {
  if (!tokens.has(puerto)) {
    const r = await fetch(`http://127.0.0.1:${puerto}/api/csrf`);
    tokens.set(puerto, (await r.json()).token);
  }
  return { Origin: `http://127.0.0.1:${puerto}`, 'X-CSRF-Token': tokens.get(puerto)! };
}
