// Lo que hay en la oscuridad.
//
// No te ve. Oye la luz. Cada vez que encendés algo —el pulso de la linterna,
// una bengala, una ráfaga— sabe desde dónde salió, y va para allá. Esa es toda
// la regla, y es la que convierte "alumbrar" en una decisión: ver y que te
// vean son el mismo acto.
//
// Lo que oye no es exacto. El error crece con la distancia, así que un pulso
// pegado a ella la trae encima y uno lejano sólo le da un rumbo. Eso es lo que
// hace que valga la pena alumbrar lejos y rápido en vez de poco y a menudo.
//
// Va más lenta que vos a propósito: siempre se le puede sacar ventaja
// caminando, nunca perderla quedándose quieto.

export const HUNTER_SPEED = 1.55;      // metros por segundo; vos caminás a 2,6
export const HUNTER_RADIUS = 0.33;
export const HUNTER_HEIGHT = 2.05;
export const HUNTER_CATCH = 0.8;       // a esta distancia te alcanzó
export const HUNTER_HEARING = 34;      // más lejos que esto, un pulso no llega
export const HUNTER_CONFUSION = 0.085; // metros de error por metro de distancia
// Pálida, pero no tanto como para quemarse en el haz. Con 0,74 lo que el
// pulso agarra es una mancha blanca sin forma: justo el detalle de la
// silueta, que es lo único que hay para leer, se pierde en el centro del cono.
export const HUNTER_ALBEDO = [0.47, 0.45, 0.42];
// Cuánto tarda en rendirse y quedarse quieta cuando llegó adonde oyó algo y no
// había nadie. Quieta es peor que buscando: no sabés dónde quedó.
export const HUNTER_PATIENCE = 6;

const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function createHunter({
    speed = HUNTER_SPEED,
    radius = HUNTER_RADIUS,
    height = HUNTER_HEIGHT,
    catchAt = HUNTER_CATCH,
    hearing = HUNTER_HEARING,
    confusion = HUNTER_CONFUSION,
    patience = HUNTER_PATIENCE,
    random = Math.random,
} = {}) {
    let pos = null;            // null = todavía no entró en el edificio
    let target = null;         // lo último que oyó
    let idle = 0;              // segundos desde que llegó al objetivo
    let heardCount = 0;

    // La misma prueba que usa el jugador: un cuadrado contra cajas alineadas,
    // y las cajas que quedan por encima de la cabeza o por debajo de los pies
    // no son paredes sino decorado — eso es lo que deja pasar bajo un dintel.
    const blocked = (boxes, x, z) => {
        const feet = pos.y;
        const head = pos.y + height;
        for (const b of boxes) {
            if (b.passable) continue;
            if (b.max.y <= feet + 0.05 || b.min.y >= head) continue;
            if (x + radius <= b.min.x || x - radius >= b.max.x) continue;
            if (z + radius <= b.min.z || z - radius >= b.max.z) continue;
            return true;
        }
        return false;
    };

    return {
        get position() { return pos; },
        get target() { return target; },
        get active() { return pos !== null; },
        get idleFor() { return idle; },
        get timesHeard() { return heardCount; },

        place(point) {
            pos = { x: point.x, y: point.y, z: point.z };
            target = null;
            idle = 0;
        },

        forget() { pos = null; target = null; idle = 0; heardCount = 0; },

        // Un destello en `point`. Devuelve true si llegó a oírlo.
        hear(point) {
            if (!pos) return false;
            const d = dist2D(pos, point);
            if (d > hearing) return false;
            // El error crece con la distancia: de cerca sabe dónde estás, de
            // lejos sabe por dónde. Un error circular y no por eje, porque por
            // eje la confusión tendría esquinas y se notaría.
            const radio = d * confusion;
            const ang = random() * Math.PI * 2;
            const r = Math.sqrt(random()) * radio;
            target = {
                x: point.x + Math.cos(ang) * r,
                y: point.y,
                z: point.z + Math.sin(ang) * r,
            };
            idle = 0;
            heardCount += 1;
            return true;
        },

        // Un paso. Devuelve si te alcanzó y a qué distancia quedó, que es lo
        // único que el juego necesita saber de ella.
        update(dt, boxes, player) {
            if (!pos) return { caught: false, distance: Infinity, moving: false };

            let moving = false;
            if (target) {
                const dx = target.x - pos.x;
                const dz = target.z - pos.z;
                const d = Math.hypot(dx, dz);
                if (d < 0.35) {
                    // Llegó. Si no había nadie, espera: quieta es peor que
                    // buscando, porque deja de darte pistas de dónde quedó.
                    idle += dt;
                    if (idle > patience) target = null;
                } else {
                    const paso = Math.min(speed * dt, d);
                    const ux = (dx / d) * paso;
                    const uz = (dz / d) * paso;
                    // Un eje por vez, igual que el jugador: una dirección
                    // bloqueada no cancela la libre, y eso sola ya le hace
                    // rodear una esquina sin saber nada de caminos.
                    if (!blocked(boxes, pos.x + ux, pos.z)) { pos.x += ux; moving = true; }
                    if (!blocked(boxes, pos.x, pos.z + uz)) { pos.z += uz; moving = true; }
                    // Si los dos ejes quedaron bloqueados está contra una
                    // esquina que no sabe rodear. Soltar el objetivo la deja
                    // volver a quedarse quieta en vez de temblar contra un
                    // muro para siempre.
                    if (!moving) { idle += dt; if (idle > patience) target = null; }
                }
            }

            const distance = dist2D(pos, player);
            return { caught: distance < catchAt, distance, moving };
        },

        // Las tres cajas que la dibujan: cuerpo, cabeza y una sombra de pies.
        // No es una figura detallada y no hace falta que lo sea: lo que se ve
        // de esto es un vistazo de medio segundo cuando el pulso la agarra.
        boxes() {
            if (!pos) return [];
            const w = radius * 0.86;
            const cabeza = 0.19;
            // El cuerpo llega hasta dentro de la cabeza, no hasta debajo. Con
            // los números justos queda un dedo de aire entre las dos y lo que
            // se ve es una cabeza flotando, que da risa y no miedo.
            const cuello = pos.y + height - cabeza * 2;
            return [
                {
                    min: { x: pos.x - w, y: pos.y + 0.12, z: pos.z - w * 0.6 },
                    max: { x: pos.x + w, y: cuello + cabeza * 0.7, z: pos.z + w * 0.6 },
                },
                {
                    min: { x: pos.x - cabeza, y: cuello, z: pos.z - cabeza },
                    max: { x: pos.x + cabeza, y: pos.y + height, z: pos.z + cabeza },
                },
                {
                    min: { x: pos.x - w * 0.8, y: pos.y, z: pos.z - w * 0.5 },
                    max: { x: pos.x + w * 0.8, y: pos.y + 0.12, z: pos.z + w * 0.5 },
                },
            ];
        },
    };
}
