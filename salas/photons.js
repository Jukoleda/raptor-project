import { castRay } from "./world.js";

// Una ráfaga de luz: un puñado de chispas que salen del ojo, viajan, rebotan
// en lo que encuentran y se van apagando. Cada una es una luz de verdad, así
// que lo que se ve no es el dibujo de un rayo sino la pared iluminada por él
// mientras pasa. Eso es lo que separa esto de un efecto: una chispa que entra
// por una puerta alumbra la sala de al lado, y la de al lado no sabe nada de
// chispas.
//
// Van como luces y no como geometría a propósito. Una luz es tres uniformes
// que se escriben cada fotograma y no cuestan nada; meterlas en la escena
// obligaría a rehacer la textura, la rejilla y el empaquetado en cada
// fotograma, que en el teléfono de la captura son 4,5 ms, un cuarto del
// presupuesto a 60 por segundo, para mover ocho cajitas. Verse se ven igual:
// el trazador les pinta un halo al pasar el rayo cerca.

export const MAX_PHOTONS = 8;
export const PHOTON_SPEED = 11;        // metros por segundo
export const PHOTON_LIFE = 2.6;        // segundos
// Son ocho a la vez, así que cada una pesa poco: ocho de 16 son ciento
// veintiocho unidades de luz sueltas en una habitación de siete metros, que es
// la sala lavada de blanco y no una ráfaga.
// Calibrada contra la linterna: ocho chispas repartidas por la sala dejan la
// imagen a algo menos de lo que deja el haz, que es lo que uno espera de una
// ráfaga que se va apagando. El área de la chispa entra en la cuenta, y es
// chica (once centímetros de lado), así que el número parece grande y no lo es.
export const PHOTON_POWER = 34;
export const PHOTON_BOUNCE_LOSS = 0.74;
export const PHOTON_SPREAD = 22;       // grados de apertura del cono
// Cada chispa sale un poco más rápida o más lenta que la de al lado. Sin esto
// las ocho van en formación, rebotan a la vez y lo que se ve es una fila india
// subiendo por una pared en vez de una ráfaga.
export const PHOTON_SPEED_JITTER = 0.18;
export const PHOTON_RADIUS = 0.055;
export const PHOTON_TINT = [1.0, 0.72, 0.42];

// Cuántos rebotes se permiten dentro de un mismo fotograma. Un tope hace falta
// porque una chispa metida en una esquina rebota sin avanzar, y sin tope eso
// es un bucle infinito dentro del bucle de dibujo.
const MAX_STEPS_PER_FRAME = 4;

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

function unitVector(v) {
    const n = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / n, y: v.y / n, z: v.z / n };
}

// Una dirección al azar dentro de un cono alrededor de `axis`. El coseno se
// sortea uniforme, no el ángulo: sorteando el ángulo las chispas se amontonan
// en el centro del cono, porque un anillo de radio grande tiene más sitio que
// uno de radio chico.
function inCone(axis, degrees, random) {
    const cosMax = Math.cos((degrees * Math.PI) / 180);
    const cosTheta = 1 - random() * (1 - cosMax);
    const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
    const phi = random() * Math.PI * 2;

    // Una base cualquiera perpendicular al eje. El vector de apoyo se elige
    // lejos del eje, o el producto vectorial sale casi nulo y la base se
    // desmorona justo cuando apuntás recto arriba o recto abajo.
    const apoyo = Math.abs(axis.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const u = unitVector({
        x: apoyo.y * axis.z - apoyo.z * axis.y,
        y: apoyo.z * axis.x - apoyo.x * axis.z,
        z: apoyo.x * axis.y - apoyo.y * axis.x,
    });
    const v = {
        x: axis.y * u.z - axis.z * u.y,
        y: axis.z * u.x - axis.x * u.z,
        z: axis.x * u.y - axis.y * u.x,
    };
    return unitVector({
        x: axis.x * cosTheta + (u.x * Math.cos(phi) + v.x * Math.sin(phi)) * sinTheta,
        y: axis.y * cosTheta + (u.y * Math.cos(phi) + v.y * Math.sin(phi)) * sinTheta,
        z: axis.z * cosTheta + (u.z * Math.cos(phi) + v.z * Math.sin(phi)) * sinTheta,
    });
}

export function createPhotons({
    max = MAX_PHOTONS,
    speed = PHOTON_SPEED,
    life = PHOTON_LIFE,
    power = PHOTON_POWER,
    loss = PHOTON_BOUNCE_LOSS,
    spread = PHOTON_SPREAD,
    jitter = PHOTON_SPEED_JITTER,
    radius = PHOTON_RADIUS,
    tint = PHOTON_TINT,
    random = Math.random,
} = {}) {
    let live = [];

    return {
        get count() { return live.length; },
        get alive() { return live.length > 0; },
        get all() { return live; },

        clear() { live = []; },

        // Dispara `count` chispas desde `origin` hacia `direction`. Si ya
        // había, las nuevas empujan a las viejas: el tope es duro porque es el
        // del shader, y quedarse con las recién disparadas es lo que uno
        // espera de un botón.
        fire(origin, direction, { count = max } = {}) {
            const axis = unitVector(direction);
            const nuevas = [];
            for (let i = 0; i < count; i++) {
                nuevas.push({
                    pos: { ...origin },
                    dir: inCone(axis, spread, random),
                    pace: 1 + (random() * 2 - 1) * jitter,
                    energy: 1,
                    age: 0,
                    bounces: 0,
                });
            }
            live = [...live, ...nuevas].slice(-max);
            return nuevas.length;
        },

        // Avanza un fotograma. Devuelve true si algo se movió, que es lo que le
        // dice al trazador que tiene que tirar lo acumulado.
        update(dt, boxes) {
            if (live.length === 0) return false;
            for (const p of live) {
                p.age += dt;
                let left = speed * p.pace * dt;
                for (let paso = 0; paso < MAX_STEPS_PER_FRAME && left > 1e-4; paso++) {
                    const hit = castRay(boxes, p.pos, p.dir, left);
                    if (!hit) {
                        p.pos = {
                            x: p.pos.x + p.dir.x * left,
                            y: p.pos.y + p.dir.y * left,
                            z: p.pos.z + p.dir.z * left,
                        };
                        break;
                    }
                    // Hasta la pared, y rebote especular. Despegada de ella su
                    // propio radio y un poco más: por un lado, pegada vuelve a
                    // chocar contra la misma cara en t≈0 y se queda clavada;
                    // por otro, una luz a un milímetro de una pared le mete un
                    // 1/d² enorme al trozo que tiene debajo y lo quema a
                    // blanco, que era lo que lavaba la sala entera.
                    const despegue = radius * 1.3;
                    p.pos = {
                        x: hit.point.x + hit.normal.x * despegue,
                        y: hit.point.y + hit.normal.y * despegue,
                        z: hit.point.z + hit.normal.z * despegue,
                    };
                    const d = 2 * dot(p.dir, hit.normal);
                    p.dir = unitVector(sub(p.dir, {
                        x: hit.normal.x * d, y: hit.normal.y * d, z: hit.normal.z * d,
                    }));
                    p.energy *= loss;
                    p.bounces += 1;
                    left -= hit.t;
                }
            }
            live = live.filter((p) => p.age < life && p.energy > 0.02);
            return true;
        },

        // Lo que el trazador necesita: una caja chiquita que emite, por chispa.
        // El brillo cae con lo que le queda de vida y con lo que perdió en cada
        // rebote, así que una chispa que lleva cuatro paredes alumbra poco, que
        // es lo que hace la luz.
        lights() {
            return live.map((p) => {
                const resto = Math.max(0, 1 - p.age / life);
                const brillo = power * p.energy * resto * resto;
                return {
                    min: { x: p.pos.x - radius, y: p.pos.y - radius, z: p.pos.z - radius },
                    max: { x: p.pos.x + radius, y: p.pos.y + radius, z: p.pos.z + radius },
                    emissive: [tint[0] * brillo, tint[1] * brillo, tint[2] * brillo],
                };
            });
        },
    };
}
