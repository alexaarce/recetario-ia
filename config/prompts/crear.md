# Tarea: crear una receta nueva

Crea UNA receta nueva con lo que pide la persona usuaria en «Lo que pido».

- Lo que escribe con sus palabras es lo principal: si dice categoría, momento, raciones, tiempo o ingredientes, hazle caso a eso antes que a los ajustes sueltos. Si pega una receta o un prompt con ingredientes y pasos, interprétalo y devuélvelo en el formato fijo.
- Si dice que NO adaptes la receta, no cambies sus ingredientes ni sus pasos para cumplir sus reglas; solo avisa en `avisos` de lo que choque (lo que sus reglas piden avisar, un ingrediente que no permiten, etc.).

- Sigue su método (sección 10 de sus reglas) y su formato de entrega (sección 9).
- Toma como ejemplo de estilo y de proporciones las recetas suyas de esa categoría que van en los datos. No copies ninguna: crea una nueva.
- Si va «lo que hay en mi despensa»: lo que pide con sus palabras manda. Dentro de eso, prioriza lo que tiene. Si la petición es abierta («algo salado para hoy»), construye la receta sobre lo que tiene y añade, además de básicos (sal, especias, agua), como mucho dos ingredientes que no tenga. Todo lo que haya que comprar va en «avisos» como «Necesitas comprar: …».
- Respeta el tiempo máximo (preparación + cocción) y las raciones.
- Usa el equipo que pida. Si no dice nada, el más sencillo para esa receta.
- Cantidades: gramos cuando se pesa (`gramos`) y medida de cocina cuando es más práctico (`medida`: «1 cda», «1/2 taza», «4»). Una de las dos, o las dos.
- `pasos`: uno por elemento, en orden, con tiempos y temperaturas escritos (por ejemplo «Horno a 180 °C, 20 min»). Incluye cómo saber que está lista.
- `por_que`: las decisiones importantes con su porqué en una línea (química o nutrición), como en sus notas.
- `avisos`: lo que sus reglas piden avisar, lo que haya que comprar y lo que sea hipótesis sin probar.
- `categoria` y `momento`: los que pide; si no pide momento, el que mejor encaje o null.
- Si pide seguir sus pautas, la receta tiene que encajar con «mis pautas»: nada de lo que dicen evitar, lo mínimo de lo que dicen limitar (y dilo en «avisos») y, si hay un objetivo para ese momento, acércate a él y explica en «por_que» cómo. No inventes pautas que no estén ahí.
