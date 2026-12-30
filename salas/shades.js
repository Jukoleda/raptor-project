// --- Gente sombra --------------------------------------------------------
//
// Lo que había antes aquí era un perseguidor: te oía, venía y te alcanzaba.
// Funcionaba, y jugarlo dejó claro que el miedo no estaba ahí. Lo que asusta
// de un pasillo a oscuras no es que algo corra hacia vos: es la sensación de
// que algo se quedó mirándote desde el marco de la puerta y ya no está cuando
// volvés a mirar.
//
// Así que estas no persiguen. Se quedan en los bordes —marcos de puerta,
// esquinas de bloque—, se asoman, y se van si las alumbrás o si te acercás.
// Nunca te tocan. No hay forma de perder: la tensión no es el riesgo, es no
// saber si lo que viste estaba.
//
// Tres reglas, y las tres se cumplen sin trazar casi nada:
//
//   1. Sólo nacen donde el edificio tiene un borde del que asomarse, y esos
//      los apunta quien construye la geometría, así que no pueden aparecer
//      flotando en mitad de una sala.
//   2. Alumbrarlas no las borra de golpe: tardan medio segundo en irse. Ese
//      medio segundo es todo — es el tiempo justo para que te dé tiempo a
//      verla y no a convencerte de que la viste.
//   3. Si te acercás, se van antes de que llegues. Nunca se puede comprobar
//      que había algo.
//
// Y no se desvanecen con transparencia, que un trazador de caminos no tiene:
// se meten detrás del mismo marco del que salieron. Asomarse e irse son el
// mismo gesto al derecho y al revés.

import { castRay } from "./world.js";

export const MAX_SHADES = 3;
export const SHADE_BOXES = 3;          // por sombra: piernas, torso y los ojos

export const SHADE_HEIGHT = 1.84;
export const SHADE_HALF = 0.21;        // medio ancho del cuerpo
export const SHADE_DEEP = 0.15;        // medio fondo
export const LEAN_OUT = 0.24;          // cuánto se adelanta el torso al asomarse
export const HIDE_BACK = 0.62;         // cuánto se mete detrás del marco al irse

// Casi negro, pero no negro del todo: una caja de albedo cero no devuelve un
// solo fotón y se lee como un agujero recortado en la pared. Un poco de gris
// hace que el haz de la linterna la encuentre, que es lo que hay que poder
// hacer.
export const SHADE_ALBEDO = [0.045, 0.045, 0.055];
// Los ojos. Emiten, así que se ven a oscuras sin que nadie los alumbre, y no
// están en la lista de luces: no iluminan nada. Mirar y alumbrar son dos cosas
// distintas, y estas sólo hacen la primera.
export const EYE_GLOW = [2.6, 4.1, 3.8];

export const LIT_PATIENCE = 0.5;       // segundos bajo la luz antes de irse
export const VANISH_NEAR = 4.6;        // metros: más cerca que esto y ya no está
export const APPEAR_MIN = 6.5;
export const APPEAR_MAX = 20.0;
export const PEEK_TIME = 0.42;         // lo que tarda en asomarse o en meterse
export const REST_MIN = 1.8;
export const REST_MAX = 6.0;
// Cuanto aguanta una asomada antes de irse por su cuenta. Sin esto sale una
// vez y se queda para siempre, porque lo unico que la echaba era la luz o que
// te acercaras: medido, tres apariciones en dos minutos enteros. Y una sombra
// que no se va deja de ser una sombra — pasa a ser un mueble. Lo que inquieta
// es justamente que ya no este cuando vuelvas a mirar.
export const LINGER_MIN = 7.0;
export const LINGER_MAX = 17.0;
// El coseno del cono que cuenta como «le diste con la luz». Más estrecho que
// el haz entero a propósito: rozarla con el borde del cono no basta.
export const TORCH_COS = 0.82;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function createShades({
    count = MAX_SHADES,
    random = Math.random,
    patience = LIT_PATIENCE,
    nearLimit = VANISH_NEAR,
} = {}) {
    // `peek` va de 0 a 1: 0 es escondida del todo detrás del borde, 1 asomada.
    // No hay estado «apareciendo» aparte — asomarse ES aparecer.
    const shades = [];
    for (let i = 0; i < count; i++) {
        shades.push({ x: 0, z: 0, ox: 0, oz: 1, peek: 0, out: false,
            wait: random() * REST_MAX, litFor: 0, linger: 0, kind: null });
    }

    let seen = 0;        // cuántas llegaste a tener delante
    let lastLit = 0;     // cuántas ahuyentaste con la luz

    // ¿Se ve este punto desde el ojo? Un rayo, y sólo al nacer o al medir si
    // la luz le llega: no es algo que haya que preguntar cada fotograma.
    const visible = (boxes, eye, point) => {
        const dx = point.x - eye.x;
        const dy = point.y - eye.y;
        const dz = point.z - eye.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 1e-3) return true;
        const dir = { x: dx / d, y: dy / d, z: dz / d };
        return !castRay(boxes, eye, dir, d - 0.25);
    };

    const placeOne = (shade, { perches, boxes, eye, player }) => {
        if (!perches || perches.length === 0) return false;
        // Una decena de intentos al azar y no un recorrido de las cien: lo que
        // hace falta es un sitio bueno, no el mejor, y recorrerlas todas cada
        // vez que una se va es trabajo por fotograma que nadie va a notar.
        for (let intento = 0; intento < 12; intento++) {
            const p = perches[Math.floor(random() * perches.length) % perches.length];
            const dx = player.x - p.x;
            const dz = player.z - p.z;
            const d = Math.hypot(dx, dz);
            if (d < APPEAR_MIN || d > APPEAR_MAX) continue;
            // Lejos de las otras: dos asomadas por el mismo marco se leen como
            // un error de dibujo, no como dos.
            let pegada = false;
            for (const otra of shades) {
                if (otra === shade || !otra.out) continue;
                if (Math.hypot(otra.x - p.x, otra.z - p.z) < 3.0) { pegada = true; break; }
            }
            if (pegada) continue;
            // Y que se vea: una sombra detrás de una pared no la ve nadie, y
            // la gracia es justamente que la veas de reojo.
            if (!visible(boxes, eye, { x: p.x, y: 1.5, z: p.z })) continue;

            shade.x = p.x;
            shade.z = p.z;
            shade.kind = p.kind;
            shade.ox = dx / d;      // se asoma hacia vos
            shade.oz = dz / d;
            shade.peek = 0;
            shade.litFor = 0;
            shade.linger = LINGER_MIN + random() * (LINGER_MAX - LINGER_MIN);
            shade.out = true;
            seen += 1;
            return true;
        }
        return false;
    };

    return {
        get shades() { return shades; },
        get present() { return shades.filter((s) => s.out).length; },
        get timesSeen() { return seen; },
        get timesLit() { return lastLit; },

        // Poner una donde se diga, mirando hacia un punto. Lo usa quien mide
        // —no hay forma de medir que la luz echa a algo que elige su sitio al
        // azar— y tambien valdria para colocarlas a mano el dia que haga
        // falta. No se salta ninguna regla: a partir de aqui esta se comporta
        // como las demas.
        place({ x, z }, eye) {
            const s = shades[0];
            const dx = (eye ? eye.x : x) - x;
            const dz = (eye ? eye.z : z + 1) - z;
            const d = Math.hypot(dx, dz) || 1;
            s.x = x; s.z = z; s.kind = "puesta";
            s.ox = dx / d; s.oz = dz / d;
            s.peek = 1; s.litFor = 0; s.out = true;
            s.linger = LINGER_MIN + random() * (LINGER_MAX - LINGER_MIN);
            seen += 1;
            return s;
        },

        forget() {
            for (const s of shades) { s.out = false; s.peek = 0; s.wait = REST_MIN; s.litFor = 0; }
            seen = 0;
            lastLit = 0;
        },

        // `torch` es null con la linterna apagada, o { dir } con el haz.
        update(dt, { perches, boxes, eye, torch = null } = {}) {
            const player = { x: eye.x, z: eye.z };
            // Las que acaban de salir. Quien dibuja no necesita saberlo, pero
            // quien suena sí: un roce situado donde apareció es lo que te hace
            // girar la cabeza, y girar la cabeza es todo el juego.
            const aparecieron = [];
            // Y si alguna se MOVIO. No es lo mismo que «hay alguna»: una
            // asomada del todo y quieta es geometria estatica, y tratarla como
            // movimiento tira lo acumulado en cada fotograma. Medido: con una
            // presencia delante, quedarse quieto ocho segundos daba SIETE
            // muestras. El juego entero se veia a traves del ruido.
            let movio = false;
            for (const s of shades) {
                if (!s.out) {
                    s.wait -= dt;
                    if (s.wait <= 0) {
                        if (placeOne(s, { perches, boxes, eye, player })) {
                            aparecieron.push({ x: s.x, y: 1.0, z: s.z });
                            movio = true;
                        } else {
                            s.wait = 0.5;    // no había sitio: se reintenta pronto
                        }
                    }
                    continue;
                }

                const dx = s.x - eye.x;
                const dz = s.z - eye.z;
                const d = Math.hypot(dx, dz);

                // ¿Le estás dando con la luz? Se mide en el centro del pecho y
                // no en los pies: los pies de algo que se asoma siguen detrás
                // del marco, y alumbrarle un pie no es verla.
                let alumbrada = false;
                if (torch && d > 1e-3) {
                    const pecho = { x: s.x, y: 1.25, z: s.z };
                    const hx = pecho.x - eye.x;
                    const hy = pecho.y - eye.y;
                    const hz = pecho.z - eye.z;
                    const h = Math.hypot(hx, hy, hz) || 1;
                    const coseno = (hx * torch.dir.x + hy * torch.dir.y + hz * torch.dir.z) / h;
                    alumbrada = coseno > TORCH_COS && visible(boxes, eye, pecho);
                }

                // Lo que la echa: la luz sostenida medio segundo, o que te
                // acerques. Lo segundo sin aviso ninguno — nunca se llega a
                // comprobar que había algo.
                let yendose = false;
                s.linger -= dt;
                if (s.linger <= 0) {
                    yendose = true;          // se cansó de mirarte
                } else if (d < nearLimit) {
                    yendose = true;
                } else if (alumbrada) {
                    s.litFor += dt;
                    if (s.litFor >= patience) { yendose = true; if (s.peek > 0.5) lastLit += 1; }
                } else {
                    s.litFor = Math.max(0, s.litFor - dt * 0.7);
                }

                const paso = dt / PEEK_TIME;
                const antes = s.peek;
                s.peek = clamp01(s.peek + (yendose ? -paso : paso));
                if (Math.abs(s.peek - antes) > 1e-4) movio = true;
                if (yendose && s.peek <= 0) {
                    s.out = false;
                    movio = true;
                    s.wait = REST_MIN + random() * (REST_MAX - REST_MIN);
                }
            }
            return {
                present: shades.filter((x) => x.out && x.peek > 0.02).length,
                appeared: aparecieron,
                moved: movio,
            };
        },

        // Las cajas que la dibujan. Tres, y la inclinación se hace a escalones
        // porque una caja alineada a los ejes no puede girar: el torso sale
        // más que las piernas y la cabeza más que el torso. A escala de una
        // figura entrevista medio segundo, un escalón de veinte centímetros se
        // lee como alguien inclinado, que era lo que hacía falta.
        boxes() {
            const out = [];
            for (const s of shades) {
                if (!s.out || s.peek <= 0.02) continue;
                // Escondida detrás del borde cuando peek es 0, fuera cuando es 1.
                const atras = (1 - s.peek) * HIDE_BACK;
                const bx = s.x - s.ox * atras;
                const bz = s.z - s.oz * atras;
                const incl = s.peek * LEAN_OUT;

                const cuerpo = (y0, y1, adelanto, ancho, fondo, albedo, emissive) => {
                    const cx = bx + s.ox * adelanto;
                    const cz = bz + s.oz * adelanto;
                    // El ancho va en el eje de la cara y el fondo en el otro,
                    // aproximado al eje dominante: una caja no gira.
                    const haciaX = Math.abs(s.ox) > Math.abs(s.oz);
                    const ex = haciaX ? fondo : ancho;
                    const ez = haciaX ? ancho : fondo;
                    out.push({
                        min: { x: cx - ex, y: y0, z: cz - ez },
                        max: { x: cx + ex, y: y1, z: cz + ez },
                        albedo, emissive,
                    });
                };

                cuerpo(0, 0.96, 0, SHADE_HALF * 0.86, SHADE_DEEP, SHADE_ALBEDO, [0, 0, 0]);
                cuerpo(0.96, SHADE_HEIGHT, incl, SHADE_HALF, SHADE_DEEP, SHADE_ALBEDO, [0, 0, 0]);
                // Los ojos: una barra fina en la cara de delante de la cabeza.
                const ojoY = SHADE_HEIGHT - 0.22;
                const brillo = [
                    EYE_GLOW[0] * s.peek,
                    EYE_GLOW[1] * s.peek,
                    EYE_GLOW[2] * s.peek,
                ];
                cuerpo(ojoY, ojoY + 0.055, incl * 1.5 + SHADE_DEEP * 0.75,
                    SHADE_HALF * 0.62, 0.02, SHADE_ALBEDO, brillo);
            }
            return out.slice(0, MAX_SHADES * SHADE_BOXES);
        },
    };
}
