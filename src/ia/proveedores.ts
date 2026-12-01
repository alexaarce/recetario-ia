// Los proveedores de IA. El resto de la app no sabe cuál se usa: lo elige LLM_PROVEEDOR en .env.
//  - claude-cli (por defecto): Claude Code por línea de comandos con tu suscripción. Sin conectores ni herramientas.
//  - openai-compatible: Ollama, LM Studio o cualquier API compatible (LLM_BASE_URL, LLM_API_KEY, LLM_MODELO).
//  - simulado: respuestas fijas de pruebas/ia-simulada/, para probar sin gastar.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from '../config.ts';

export type Peticion = {
  tarea: string;
  sistema: string;
  texto: string;
  esquemaJson: unknown;
  imagenes?: string[];      // rutas absolutas de imágenes (capturas)
  carpetaImagenes?: string; // la única carpeta que puede leer el modelo
};
export type Respuesta = { datos: unknown; modelo: string; entrada: number | null; salida: number | null };

export class ErrorIA extends Error {}

export const proveedor = () => (process.env.LLM_PROVEEDOR || 'claude-cli').trim();
export const modelo = () => (process.env.LLM_MODELO || 'haiku').trim();

function rutaClaude(): string {
  const env = process.env.CLAUDE_CLI_RUTA?.trim();
  if (env) return env;
  const local = path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
  return existsSync(local) ? local : 'claude';
}

/** Claude Code en modo mínimo. Cada llamada mide unos 1.500 tokens de base (prueba del 10/11/2026). */
function claudeCli(p: Peticion): Promise<Respuesta> {
  const conImagenes = !!p.imagenes?.length;
  const args = [
    '-p', '--model', modelo(), '--output-format', 'json',
    '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--disable-slash-commands',
    '--system-prompt', p.sistema,
    '--json-schema', JSON.stringify(p.esquemaJson),
  ];
  // Para leer capturas solo se permite la herramienta de leer archivos, encerrada en la carpeta de esas capturas.
  if (conImagenes) args.push('--tools', 'Read', '--restricted', '--permission-prompts', 'none');
  else args.push('--tools', '');
  const texto = conImagenes
    ? `${p.texto}\n\n## Capturas, en orden\n${p.imagenes!.map((f, i) => `${i + 1}. ${path.basename(f)}`).join('\n')}\nLéelas con la herramienta Read (están en la carpeta de trabajo).`
    : p.texto;

  return new Promise((ok, mal) => {
    const hijo = spawn(rutaClaude(), args, { cwd: p.carpetaImagenes ?? RAIZ, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '';
    const limite = setTimeout(() => { hijo.kill(); mal(new ErrorIA('La IA ha tardado demasiado. Vuelve a intentarlo.')); }, 180_000);
    hijo.stdout.on('data', d => { out += d; });
    hijo.stderr.on('data', d => { err += d; });
    hijo.on('error', () => { clearTimeout(limite); mal(new ErrorIA('No se encontró Claude Code en este ordenador. Pon su ruta en CLAUDE_CLI_RUTA del .env.')); });
    hijo.on('close', () => {
      clearTimeout(limite);
      let j: Record<string, any>;
      try { j = JSON.parse(out); } catch { return mal(new ErrorIA(err.includes('login') ? 'Claude Code no tiene la sesión iniciada en este ordenador.' : 'Claude Code no respondió bien. Vuelve a intentarlo.')); }
      if (j.is_error) return mal(new ErrorIA(/limit|usage/i.test(String(j.result)) ? 'Has llegado al límite de uso de tu plan de Claude. Prueba más tarde.' : 'Claude Code devolvió un error. Vuelve a intentarlo.'));
      const u = j.usage ?? {};
      let datos = j.structured_output;
      if (datos === undefined) { try { datos = JSON.parse(String(j.result ?? '')); } catch { datos = null; } }
      ok({
        datos,
        modelo: Object.keys(j.modelUsage ?? {})[0] ?? modelo(),
        entrada: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        salida: u.output_tokens ?? null,
      });
    });
    hijo.stdin.end(texto);
  });
}

async function openaiCompatible(p: Peticion): Promise<Respuesta> {
  const base = (process.env.LLM_BASE_URL ?? '').replace(/\/$/, '');
  if (!base) throw new ErrorIA('Falta LLM_BASE_URL en el .env.');
  const contenido: unknown[] = [{ type: 'text', text: `${p.texto}\n\nResponde SOLO con un JSON que cumpla este esquema:\n${JSON.stringify(p.esquemaJson)}` }];
  for (const f of p.imagenes ?? []) {
    const tipo = f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    contenido.push({ type: 'image_url', image_url: { url: `data:${tipo};base64,${readFileSync(f).toString('base64')}` } });
  }
  const r = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(process.env.LLM_API_KEY ? { authorization: `Bearer ${process.env.LLM_API_KEY}` } : {}) },
    body: JSON.stringify({ model: modelo(), messages: [{ role: 'system', content: p.sistema }, { role: 'user', content: contenido }], response_format: { type: 'json_object' } }),
    signal: AbortSignal.timeout(180_000),
  }).catch(() => { throw new ErrorIA('No se pudo conectar con el proveedor de IA.'); });
  if (!r.ok) throw new ErrorIA(`El proveedor de IA respondió con error ${r.status}.`);
  const j = await r.json();
  let datos: unknown = null;
  try { datos = JSON.parse(j.choices?.[0]?.message?.content ?? ''); } catch { /* se valida después */ }
  return { datos, modelo: j.model ?? modelo(), entrada: j.usage?.prompt_tokens ?? null, salida: j.usage?.completion_tokens ?? null };
}

async function simulado(p: Peticion): Promise<Respuesta> {
  const f = path.join(RAIZ, 'pruebas', 'ia-simulada', `${p.tarea}.json`);
  if (!existsSync(f)) throw new ErrorIA(`No hay respuesta simulada para «${p.tarea}».`);
  return { datos: JSON.parse(readFileSync(f, 'utf8')), modelo: 'simulado', entrada: 0, salida: 0 };
}

export function llamar(p: Peticion): Promise<Respuesta> {
  const pr = proveedor();
  if (pr === 'claude-cli') return claudeCli(p);
  if (pr === 'openai-compatible') return openaiCompatible(p);
  if (pr === 'simulado') return simulado(p);
  throw new ErrorIA(`Proveedor de IA desconocido: ${pr}.`);
}
