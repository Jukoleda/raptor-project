// Resolución automática: medir los fotogramas y mover la resolución, en vez de
// preguntarle al usuario qué GPU tiene o adivinarlo desde el código. El mismo
// número de píxeles es fluido en una tarjeta dedicada y diapositivas en un
// rasterizador por software, y no hay forma de saber cuál te tocó sin probar.
//
// Esto es una función pura y no está metida dentro del bucle de dibujo porque
// su único riesgo es de política, no de píxeles: una regla de este tipo falla
// oscilando, y una oscilación tarda segundos en aparecer, no se ve en una
// captura y se confunde con "a veces va mal". Aquí se puede simular una máquina
// entera en un milisegundo y comprobar que se queda quieta.

// `levels` son las alturas de trazado, de menor a mayor.
//
// `floor` y `ceiling` son los fotogramas por segundo por debajo de los cuales
// hay que bajar y por encima de los cuales se puede subir. Entre los dos queda
// una banda muerta donde no se toca nada.
//
// Pero una banda muerta sola no basta, y esta es la parte que importa: bajar la
// resolución sube los fotogramas, así que la regla se alimenta a sí misma.
// Bajás porque ibas a 36, ahora vas a 58, eso invita a subir, y subir te
// devuelve a 36. Un escalón puede cruzar la banda entera de un salto, y
// entonces no hay banda que valga. Por eso además se *aprende* un techo: el
// nivel que ya se probó y no dio no se vuelve a probar, hasta que cambie algo
// que cambie lo que cuesta un fotograma.
export function createAutoScale({
    levels,
    floor = 45,
    ceiling = 56,
    dropPatience = 1.2,
    climbPatience = 5,
} = {}) {
    const top = levels.length - 1;
    let cap = top;
    let waited = 0;

    return {
        // Lo más alto que todavía no se ha demostrado insostenible.
        get cap() { return cap; },
        // Cuánto lleva pidiendo lo mismo sin que se le haga caso.
        get waited() { return waited; },

        // Olvida lo aprendido. Se llama cuando cambia lo que cuesta un
        // fotograma por razones ajenas a la resolución: otra ventana, otro
        // número de rebotes. El techo aprendido valía para el coste de antes.
        forget() {
            cap = top;
            waited = 0;
        },

        // Devuelve el índice que toca ahora, que casi siempre es el mismo.
        // `limit` es un tope de fuera —no tiene sentido trazar más alto que el
        // lienzo— y a diferencia del techo aprendido no se recuerda.
        step(index, fps, seconds, limit = top) {
            const slow = fps < floor && index > 0;
            const spare = fps > ceiling && index < cap && index < limit;
            if (!slow && !spare) {
                waited = 0;
                return index;
            }
            waited += seconds;
            // Rápido para bajar, lento para subir. Bajar protege la fluidez,
            // que es lo que se nota; subir la arriesga a cambio de un detalle
            // que, sobre una imagen que ya viene ampliada, casi no se ve.
            if (waited < (slow ? dropPatience : climbPatience)) return index;
            waited = 0;
            if (slow) {
                cap = Math.min(cap, index - 1);
                return index - 1;
            }
            return index + 1;
        },
    };
}
