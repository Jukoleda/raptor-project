import { cellAt } from "./world.js";
import { routeBetween, crossing, centreOf, findPath } from "./pathfind.js";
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

export const HUNTER_SPEED = 2.3;       // el jugador camina a 2.6; antes 1.55,
// y a esa velocidad no te alcanzaba nunca si estabas explorando: lo que se
// veía desde adentro era que no existía.
export const HUNTER_RADIUS = 0.33;
export const HUNTER_HEIGHT = 2.05;
export const HUNTER_CATCH = 0.8;       // a esta distancia te alcanzó
export const HUNTER_HEARING = 48;      // más lejos que esto, un pulso no llega
export const HUNTER_CONFUSION = 0.085; // metros de error por metro de distancia
// Pálida, pero no tanto como para quemarse en el haz. Con 0,74 lo que el
// pulso agarra es una mancha blanca sin forma: justo el detalle de la
// silueta, que es lo único que hay para leer, se pierde en el centro del cono.
export const HUNTER_ALBEDO = [0.47, 0.45, 0.42];
// Y brilla un poco por sí misma. Sin esto es invisible hasta que la tenés
// encima: a veinte metros, en un edificio a oscuras, el haz de la linterna ya
// no llega, así que una figura que sólo refleja luz es una figura que nadie ve
// llegar nunca. Es poco —se lee como una mancha pálida en el fondo, no como
// una lámpara— pero es lo que hace que el modo se pueda aprender jugando.
export const HUNTER_GLOW = [0.055, 0.045, 0.05];
// Cuánto tarda en rendirse y quedarse quieta cuando llegó adonde oyó algo y no
// había nadie. Quieta es peor que buscando: no sabés dónde quedó.
export const HUNTER_PATIENCE = 6;
// Cuánto se apunta más allá del hueco al cruzar una puerta, en metros.
export const CROSS_OVER = 0.9;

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
    // La semilla del edificio. Hace falta para saber por dónde se pasa de una
    // sala a otra, que sale del hash igual que las paredes.
    seed = 1,
} = {}) {
    let pos = null;            // null = todavía no entró en el edificio
    let target = null;         // lo último que oyó
    let idle = 0;              // segundos desde que llegó al objetivo
    let heardCount = 0;
    let wandering = false;     // se rindió y se está yendo a otra parte
    // El camino de salas hasta el objetivo, y por qué tramo va. Sin esto
    // camina en línea recta y resbala contra lo que choque, que alcanza para
    // rodear una esquina y no para cruzar una puerta — para pasar una puerta
    // casi siempre hay que alejarse primero del objetivo.
    let route = null;

    // La misma prueba que usa el jugador: un cuadrado contra cajas alineadas,
    // y las cajas que quedan por encima de la cabeza o por debajo de los pies
    // no son paredes sino decorado — eso es lo que deja pasar bajo un dintel.
    const blocked = (boxes, x, z, y = pos.y) => {
        const feet = y;
        const head = y + height;
        for (const b of boxes) {
            if (b.passable) continue;
            // El borde de la ventana no es una pared del edificio: está ahí
            // para que no se vea el vacío. Quien camina sí lo cruza, y por eso
            // caminar no se decide mirando las cajas sino el hash, que sabe
            // dónde están las puertas también fuera de lo que hay cargado.
            if (b.edge) continue;
            if (b.max.y <= feet + 0.05 || b.min.y >= head) continue;
            if (x + radius <= b.min.x || x - radius >= b.max.x) continue;
            if (z + radius <= b.min.z || z - radius >= b.max.z) continue;
            return true;
        }
        return false;
    };

    // Cuando se rinde no se queda clavada donde estaba: se va a otra sala.
    //
    // Quedarse quieta es silencio, y el silencio no enseña nada: el jugador
    // nunca descubre que puede perderla. Irse se OYE alejarse, y con el sonido
    // situado eso es la regla entera explicada sin una sola línea de texto.
    const wanderOff = () => {
        const aqui = cellAt(pos.x, pos.z, seed);
        for (let intento = 0; intento < 12; intento++) {
            const c = aqui.c + Math.round((random() * 2 - 1) * 4);
            const r = aqui.r + Math.round((random() * 2 - 1) * 4);
            if (c === aqui.c && r === aqui.r) continue;
            if (!findPath(aqui, { c, r }, seed)) continue;
            const p = centreOf(c, r, seed);
            target = { x: p.x, z: p.z };
            route = null;
            idle = 0;
            wandering = true;
            return;
        }
        // Si no hay a dónde, quieta: es mejor que caminar contra una pared.
        target = null;
        route = null;
        wandering = false;
    };

    return {
        get position() { return pos; },
        get target() { return target; },
        get active() { return pos !== null; },
        get idleFor() { return idle; },
        get routeLength() { return route ? route.length : 0; },
        get timesHeard() { return heardCount; },
        // True mientras se está yendo por su cuenta: no te está buscando.
        get wandering() { return wandering; },

        // ¿Cabe acá de pie? Es la MISMA pregunta que usa para caminar, a
        // propósito: preguntar una cosa al nacer y otra al moverse es cómo se
        // nace dentro de un prop y no se sale nunca. El generador pone bloques
        // de hasta metro y medio en algunas salas, y el centro de una celda
        // —que es donde conviene nacer, porque las paredes viven en las
        // líneas— a veces es exactamente ese bloque.
        canStandAt(boxes, point) {
            return !blocked(boxes, point.x, point.z, point.y ?? 0);
        },
        place(point) {
            pos = { x: point.x, y: point.y, z: point.z };
            target = null;
            wandering = false;
            route = null;
            idle = 0;
        },

        forget() {
            pos = null; target = null; route = null; idle = 0; heardCount = 0;
            wandering = false;
        },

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
            wandering = false;     // te oyó: deja de irse y vuelve a venir
            route = null;      // lo que oyó es nuevo: el camino viejo ya no va
            return true;
        },

        // Un paso. Devuelve si te alcanzó y a qué distancia quedó, que es lo
        // único que el juego necesita saber de ella.
        update(dt, boxes, player) {
            if (!pos) return { caught: false, distance: Infinity, moving: false };

            let moving = false;
            if (target) {
                // A dónde apuntar ahora: no al objetivo, sino al hueco por el
                // que se sale de esta sala hacia la siguiente del camino. El
                // objetivo sólo se persigue directo cuando ya se está en su
                // sala; antes de eso, apuntarle derecho es apuntarle a una
                // pared.
                const aqui = cellAt(pos.x, pos.z, seed);
                if (!route || route[0].c !== aqui.c || route[0].r !== aqui.r) {
                    route = routeBetween(pos, target, seed);
                }

                let hacia = target;
                if (route && route.length > 1) {
                    const hueco = crossing(route[0], route[1], seed);
                    // Y un poco MÁS ALLÁ del hueco, dentro de la sala que
                    // viene. Apuntando al hueco exacto se queda clavada ahí:
                    // parada sobre la línea de la pared, la celda en la que
                    // está sigue siendo la de antes, así que vuelve a pedir el
                    // mismo camino y a apuntar al punto donde ya está. Lo
                    // medí: llegaba a 9,9 m y se quedaba los noventa segundos.
                    const centro = centreOf(route[1].c, route[1].r, seed);
                    const vx = centro.x - hueco.x;
                    const vz = centro.z - hueco.z;
                    const v = Math.hypot(vx, vz) || 1;
                    hacia = {
                        x: hueco.x + (vx / v) * CROSS_OVER,
                        z: hueco.z + (vz / v) * CROSS_OVER,
                    };
                }

                const dx = hacia.x - pos.x;
                const dz = hacia.z - pos.z;
                const d = Math.hypot(dx, dz);

                const ultimo = !route || route.length <= 1;
                if (ultimo && d < 0.35) {
                    // Llegó adonde oyó algo. Si no había nadie, espera:
                    // quieta es peor que buscando, porque deja de darte
                    // pistas de dónde quedó.
                    idle += dt;
                    if (idle > patience) wanderOff();
                } else {
                    const paso = Math.min(speed * dt, d);
                    const ux = (dx / d) * paso;
                    const uz = (dz / d) * paso;
                    const eraX = pos.x;
                    const eraZ = pos.z;

                    // Un eje por vez, igual que el jugador: una dirección
                    // bloqueada no cancela la libre.
                    if (!blocked(boxes, pos.x + ux, pos.z)) pos.x += ux;
                    if (!blocked(boxes, pos.x, pos.z + uz)) pos.z += uz;

                    // Y si no se movió, rodear: un paso perpendicular, al lado
                    // que esté libre. Esto es lo que saca de un prop —el
                    // generador los pone en medio de algunas salas— sin
                    // necesitar que el camino los conozca. Un paso por
                    // fotograma alcanza: en cuanto se sale de la sombra del
                    // bloque, el rumbo de siempre vuelve a funcionar.
                    if (pos.x === eraX && pos.z === eraZ) {
                        const px = -uz;
                        const pz = ux;
                        if (!blocked(boxes, pos.x + px, pos.z + pz)) {
                            pos.x += px; pos.z += pz;
                        } else if (!blocked(boxes, pos.x - px, pos.z - pz)) {
                            pos.x -= px; pos.z -= pz;
                        }
                    }

                    // Y moverse se mide por haberse movido, no por que una rama
                    // haya corrido. Apuntando justo a un eje, el paso del otro
                    // es cero: preguntar si cabe en `pos.z + 0` es preguntar
                    // por donde ya está, que está libre, así que sumaba cero y
                    // se daba por movida. Quedaba congelada diciendo que
                    // caminaba — `idle` no subía nunca, no replanificaba nunca,
                    // y desde adentro eso se ve igual que si no existiera.
                    const avanzo = Math.hypot(pos.x - eraX, pos.z - eraZ);
                    moving = avanzo > paso * 0.2;
                    if (!moving) {
                        // Atascada de verdad: el camino no sirve. Tirarlo y
                        // volver a pedirlo es mejor que esperar.
                        route = null;
                        idle += dt;
                        if (idle > patience) wanderOff();
                    }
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
