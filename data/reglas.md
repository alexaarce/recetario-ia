# Reglas del recetario (ejemplo)

Este archivo va en el contexto de cada petición a la IA. Cámbialo por tus propias reglas.
Las reglas que la app comprueba por sí sola están en `config/reglas.json`.

1. Vegetariano: sin carne ni pescado. La app no deja guardar lo que proponga la IA si lo lleva.
2. Sin gluten: nada de trigo, cebada, centeno ni espelta. La app también lo comprueba.
3. Frutos secos: se pueden usar, pero la receta siempre lo avisa.
4. Recetas sencillas, de menos de 45 minutos entre preparación y cocción.
