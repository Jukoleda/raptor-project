// Las Salas — an endless building.
//
// There is no plan. There is a *function* from a place to what is there, and it
// gives the same answer every time it is asked, for ever, in every direction.
// Walk east for an hour and the rooms keep coming; walk back and they are the
// rooms you left, down to the colour of the walls and which door was open.
//
// That is the only honest way to do infinite, and it falls out of one rule:
// **nothing is ever decided by looking at a neighbour.** Every question —
// where is this wall, how tall is this room, is this door open, what colour is
// it — is answered by hashing the coordinates it belongs to. No accumulation,
// no growth from a seed point, no state. Two chunks generated an hour apart
// agree at their seam because neither one ever consulted the other.
//
// The renderer cannot hold an infinite building, of course: the scene travels
// to the GPU as a texture of a fixed size. So what it holds is a **window** of
// cells around the player, rebuilt when the player crosses into a new cell. The
// window is the part you can see; the function is the part that exists.
//
// Three things had to be designed around that:
//
//   - **The lattice is global.** Column line `i` is at `i × CELL + jitter(i)`,
//     evaluated in constant time for any `i`, so a wall is in the same place
//     whichever window it is generated in. A cumulative sum would have needed a
//     starting point, and an infinite world has none.
//   - **Rooms are decided inside a 2×2 block.** A hash per block chooses how
//     its four cells are carved up — four small rooms, two dominoes, or one
//     hall — so a merged room never straddles a block and never has to ask a
//     cell outside it whether they are the same room.
//   - **Doors are decided per wall**, by hashing the wall. Both cells agree
//     because both ask about the same wall.

export const CELL = 6.4;        // average cell, metres
export const JITTER = 1.5;      // how much a lattice line may wander from its average
export const WALL = 0.3;
export const DOOR_WIDTH = 2.0;
export const DOOR_HEIGHT = 2.3;

const MIN_HEIGHT = 2.7;
const MAX_HEIGHT = 4.6;

// How many walls between rooms are open. Below about half, a square lattice
// stops percolating and the building fills with sealed pockets; this is well
// above that, and `reachableShare` in the tests measures what it actually buys.
const DOOR_CHANCE = 0.62;
// How many rooms get a lamp. The rest are lit by what comes through the door.
const LIT_CHANCE = 0.62;

export const MATERIAL = { DIFFUSE: 0, MIRROR: 1 };

// Ceilings for the window the renderer holds. Bigger windows mean more of the
// building is real at once and a longer rebuild when it moves.
export const MAX_BOXES = 384;

// --- Interruptores --------------------------------------------------------
//
// Desde el primer dia este archivo dice que con las luces apagadas el edificio
// conserva todas sus lamparas: «el plano es el mismo plano, solo que nadie las
// encendio». Eso era un comentario sobre como esta escrito el codigo. Ahora es
// el juego: cada sala con lampara tiene su llave, y encenderla es lo unico que
// hay que hacer aqui dentro.
export const SWITCH_HEIGHT = 1.15;     // a la altura de la mano
export const SWITCH_W = 0.075;         // medio ancho de la placa
export const SWITCH_TALL = 0.11;       // media altura
export const SWITCH_OUT = 0.035;       // cuanto sobresale de la pared
// Un punto luminoso, como el de un interruptor de pasillo. Lo justo para
// encontrarlo a oscuras sin que alumbre nada: lo que hace falta en un juego
// cuya unica pregunta es a donde ir.
export const SWITCH_GLOW = [0.10, 0.17, 0.12];
export const SWITCH_GLOW_ON = [0.16, 0.42, 0.20];
export const SWITCH_PLATE = [0.72, 0.74, 0.70];
// Hasta donde llega el brazo. Generoso a proposito: pelearse con un radio de
// interaccion no es la clase de dificultad que este juego quiere tener.
export const SWITCH_REACH = 1.9;
// Cuanto se mete el cuerpo desde la jamba hacia el hueco.
const JAMB_IN = 0.3;

// Lo que da una lampara de techo.
//
// Estuvo en 7 desde el principio y nunca se noto, porque el modo con todas las
// lamparas encendidas sube ADEMAS la luz ambiente cinco veces (ver uSky en la
// demo), y esa era la que iluminaba las fotos que yo daba por buenas. Con el
// edificio a oscuras y una sola lampara, 7 deja la sala en 0,0009 — el valor
// del ambiente, o sea nada. Medido desde la misma camara: 7 da 0,0009 y 60 da
// 0,0060. Encender una sala es el unico premio que este juego reparte, asi que
// tiene que verse.
export const LAMP_POWER = 34.0;
export const LIT_ROOMS = 7;

const ROOM_COLORS = [
    [0.70, 0.20, 0.17], [0.21, 0.52, 0.29], [0.22, 0.34, 0.68], [0.70, 0.56, 0.17],
    [0.52, 0.22, 0.58], [0.17, 0.54, 0.56], [0.64, 0.33, 0.20], [0.30, 0.44, 0.24],
];
const LIGHT_COLORS = [
    [1.00, 0.86, 0.62], [0.66, 0.80, 1.00], [1.00, 0.72, 0.52],
    [0.74, 1.00, 0.82], [0.92, 0.78, 1.00],
];
const FLOOR_COLOR = [0.55, 0.53, 0.50];
const CEILING_COLOR = [0.42, 0.41, 0.39];

// --- The hash -------------------------------------------------------------
//
// Everything in the world comes out of this. It has to be fast, well mixed, and
// the same for negative coordinates as for positive — a world that is only
// infinite to the north-east is not infinite.

function hash(a, b, salt, seed) {
    let h = (seed ^ 0x9e3779b9) | 0;
    h = Math.imul(h ^ (a | 0), 0x85ebca6b); h ^= h >>> 13;
    h = Math.imul(h ^ (b | 0), 0xc2b2ae35); h ^= h >>> 16;
    h = Math.imul(h ^ (salt | 0), 0x27d4eb2f); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
}

// --- The lattice ----------------------------------------------------------

// Where column line `i` sits. Constant time for any `i`, positive or negative,
// which is what makes the lattice global rather than grown from an origin.
export const colEdge = (i, seed) => i * CELL + (hash(i, 0, 11, seed) - 0.5) * 2 * JITTER;
export const rowEdge = (j, seed) => j * CELL + (hash(0, j, 23, seed) - 0.5) * 2 * JITTER;

// Which cell a world point is in. The lines wander by at most JITTER, so the
// true cell is within one of the straight-line guess, and a short walk finds it.
export function cellAt(x, z, seed) {
    let c = Math.floor(x / CELL);
    while (colEdge(c, seed) > x) c--;
    while (colEdge(c + 1, seed) <= x) c++;
    let r = Math.floor(z / CELL);
    while (rowEdge(r, seed) > z) r--;
    while (rowEdge(r + 1, seed) <= z) r++;
    return { c, r };
}

// --- Rooms ----------------------------------------------------------------

// How a 2×2 block of cells is carved into rooms. The index is the cell's place
// in the block (0 = NW, 1 = NE, 2 = SW, 3 = SE) and the value is which room of
// that block it belongs to.
//
// Deciding this per block rather than per cell is what keeps a merged room from
// ever needing to ask a cell outside its own block whether they are one room —
// which is the question that cannot be answered in an infinite world without
// state.
const PARTITIONS = [
    [0, 1, 2, 3],   // cuatro salas pequeñas
    [0, 0, 1, 1],   // dos salas anchas
    [0, 1, 0, 1],   // dos salas profundas
    [0, 0, 0, 0],   // una sala grande
    [0, 0, 1, 2],   // una ancha arriba, dos pequeñas
    [0, 1, 2, 2],   // dos pequeñas arriba, una ancha
    [0, 1, 0, 2],   // una profunda a la izquierda
    [0, 1, 2, 1],   // una profunda a la derecha
];

// Floor division that keeps working for negative coordinates, which `/` and
// `%` in JavaScript famously do not.
const blockOf = (v) => Math.floor(v / 2);
const inBlock = (v) => ((v % 2) + 2) % 2;

const partitionOf = (bc, br, seed) =>
    PARTITIONS[Math.floor(hash(bc, br, 7, seed) * PARTITIONS.length) % PARTITIONS.length];

// A stable identity for the room a cell belongs to.
export function roomIdOf(c, r, seed) {
    const bc = blockOf(c);
    const br = blockOf(r);
    const slot = partitionOf(bc, br, seed)[inBlock(r) * 2 + inBlock(c)];
    return `${bc},${br},${slot}`;
}

// Every cell of a room, from its identity alone. This matters more than it
// looks: the first version collected a room's cells as the window happened to
// walk over them, so a room straddling the window edge was seen with only half
// its cells. Its "biggest cell" was then a different cell, and its lamp hung
// somewhere else — which meant two overlapping windows disagreed about a room
// they both contained, and the building quietly rearranged itself behind you as
// you walked. A room has to be a function of its id and nothing else.
export function roomCells(id, seed) {
    const [bc, br, slot] = id.split(",").map(Number);
    const partition = partitionOf(bc, br, seed);
    const cells = [];
    for (let i = 0; i < 4; i++) {
        if (partition[i] !== slot) continue;
        cells.push({ c: bc * 2 + (i % 2), r: br * 2 + Math.floor(i / 2) });
    }
    return cells;
}

// Everything about a room, from its identity alone — so two windows that both
// contain it describe it identically.
export function roomInfo(id, seed) {
    const [bc, br, slot] = id.split(",").map(Number);
    const h = (salt) => hash(bc * 7919 + slot, br, salt, seed);
    const cells = roomCells(id, seed);

    // The middle of the room's roomiest cell. The centre of the bounding box is
    // not that — a merged room can be L-shaped, and the centre of an L's box is
    // in the notch, which belongs to somebody else.
    const widest = cells.reduce((best, cell) => {
        const area = (colEdge(cell.c + 1, seed) - colEdge(cell.c, seed))
            * (rowEdge(cell.r + 1, seed) - rowEdge(cell.r, seed));
        return area > best.area ? { cell, area } : best;
    }, { cell: cells[0], area: -1 }).cell;

    return {
        id, cells,
        height: MIN_HEIGHT + h(31) * (MAX_HEIGHT - MIN_HEIGHT),
        colour: ROOM_COLORS[Math.floor(h(37) * ROOM_COLORS.length) % ROOM_COLORS.length],
        lit: h(41) < LIT_CHANCE,
        tint: LIGHT_COLORS[Math.floor(h(43) * LIGHT_COLORS.length) % LIGHT_COLORS.length],
        mirror: h(47) < 0.1,
        prop: h(53),
        anchor: {
            cell: widest,
            x: (colEdge(widest.c, seed) + colEdge(widest.c + 1, seed)) / 2,
            z: (rowEdge(widest.r, seed) + rowEdge(widest.r + 1, seed)) / 2,
            width: colEdge(widest.c + 1, seed) - colEdge(widest.c, seed),
            depth: rowEdge(widest.r + 1, seed) - rowEdge(widest.r, seed),
        },
    };
}

// --- Doors ----------------------------------------------------------------

// Is the wall between two neighbouring cells open? Asked about the *wall*, so
// both sides get the same answer without talking to each other. `axis` is 0 for
// the vertical line west of (c, r) and 1 for the horizontal line north of it.
export function hasDoor(c, r, axis, seed) {
    return hash(c, r, axis === 0 ? 61 : 67, seed) < DOOR_CHANCE;
}

// --- Geometry -------------------------------------------------------------

const box = (min, max, { albedo = FLOOR_COLOR, emissive = [0, 0, 0], material = MATERIAL.DIFFUSE, passable = false, edge = false } = {}) => ({
    min: { x: min[0], y: min[1], z: min[2] },
    max: { x: max[0], y: max[1], z: max[2] },
    albedo, emissive, material, passable, edge,
});

function wallRun(out, { axis, centre, from, to, height, albedo, material, doorway, edge = false }, perches = null) {
    const half = WALL / 2;
    const push = (a0, a1, y0, y1) => {
        if (a1 - a0 < 1e-4 || y1 - y0 < 1e-4) return;
        if (axis === "x") out.push(box([centre - half, y0, a0], [centre + half, y1, a1], { albedo, material, edge }));
        else out.push(box([a0, y0, centre - half], [a1, y1, centre + half], { albedo, material, edge }));
    };

    if (!doorway || to - from < DOOR_WIDTH + 0.6) { push(from, to, 0, height); return; }
    const mid = (from + to) / 2;
    push(from, mid - DOOR_WIDTH / 2, 0, height);
    push(mid + DOOR_WIDTH / 2, to, 0, height);
    push(mid - DOOR_WIDTH / 2, mid + DOOR_WIDTH / 2, DOOR_HEIGHT, height);

    // Los dos lados del marco. Es donde se queda algo que te mira: pegado a la
    // jamba, medio cuerpo dentro de la otra sala. Lo apunta quien abre el
    // hueco porque es el unico sitio del codigo que sabe donde quedo.
    if (perches) {
        for (const lado of [-1, 1]) {
            const a = mid + lado * (DOOR_WIDTH / 2 - JAMB_IN);
            perches.push(axis === "x" ? { x: centre, z: a, kind: "puerta" } : { x: a, z: centre, kind: "puerta" });
        }
    }
}

// --- The window -----------------------------------------------------------

// The part of the endless building the renderer holds: every cell within
// `radius` of `centre`, as boxes. Pure, and a function of the centre and the
// seed only, so the same window built twice is identical and two overlapping
// windows agree about everything they share.
export function buildWindow({ seed = 1, centre = { c: 0, r: 0 }, radius = 3, lamps = true, extra = [] } = {}) {
    // `lamps` acepta true, false o una funcion (roomId) => bool. Lo tercero es
    // lo que deja que la planta se encienda sala por sala sin que este archivo
    // tenga que recordar nada: quien sabe que llaves se pulsaron es quien
    // juega, y aqui solo se pregunta.
    const lampOn = typeof lamps === "function" ? lamps : () => !!lamps;
    const boxes = [];
    const lights = [];
    const rooms = new Map();
    // Donde puede quedarse algo que se asoma: marcos de puerta y esquinas de
    // los bloques. Las apunta quien las construye, que es el unico que sabe
    // donde quedaron.
    const perches = [];

    const c0 = centre.c - radius;
    const c1 = centre.c + radius;
    const r0 = centre.r - radius;
    const r1 = centre.r + radius;

    const infoFor = (c, r) => {
        const id = roomIdOf(c, r, seed);
        if (!rooms.has(id)) rooms.set(id, roomInfo(id, seed));
        return rooms.get(id);
    };

    // Floor, one slab under the whole window. The tracer pulls boxes this big
    // out of its acceleration grid and tests them once per ray.
    const west = colEdge(c0, seed) - WALL;
    const east = colEdge(c1 + 1, seed) + WALL;
    const north = rowEdge(r0, seed) - WALL;
    const south = rowEdge(r1 + 1, seed) + WALL;
    boxes.push(box([west, -WALL, north], [east, 0, south], { albedo: FLOOR_COLOR }));

    // Ceilings: one per cell, at its room's height. Per cell and not per room
    // because a merged room can be L-shaped, and an L is not a box.
    for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
            const info = infoFor(c, r);
            boxes.push(box(
                [colEdge(c, seed) - WALL / 2, info.height, rowEdge(r, seed) - WALL / 2],
                [colEdge(c + 1, seed) + WALL / 2, info.height + WALL, rowEdge(r + 1, seed) + WALL / 2],
                { albedo: CEILING_COLOR },
            ));
        }
    }

    // Walls on the column lines. One line past the east edge, so the window is
    // closed on that side rather than opening onto nothing.
    for (let c = c0; c <= c1 + 1; c++) {
        for (let r = r0; r <= r1; r++) {
            const left = c > c0 ? infoFor(c - 1, r) : null;
            const right = c <= c1 ? infoFor(c, r) : null;
            if (left && right && left.id === right.id) continue;
            const owner = right ?? left;
            const other = left && right ? left : null;
            const mirror = owner.mirror && other !== null;
            wallRun(boxes, {
                axis: "x",
                centre: colEdge(c, seed),
                from: rowEdge(r, seed) - WALL / 2,
                to: rowEdge(r + 1, seed) + WALL / 2,
                height: Math.max(owner.height, other ? other.height : 0) + WALL,
                albedo: mirror ? [0.93, 0.94, 0.96] : owner.colour,
                material: mirror ? MATERIAL.MIRROR : MATERIAL.DIFFUSE,
                doorway: other !== null && hasDoor(c, r, 0, seed),
                // El borde de la ventana, no una pared del edificio: está ahí
                // para que no se vea el vacío, y no tiene puerta porque no es
                // nada. Quien camine y no sólo mire tiene que poder
                // atravesarla — si no, lo que nazca del otro lado queda
                // encerrado afuera para siempre, y desde adentro eso se ve
                // exactamente igual que si no hubiera nada.
                edge: other === null,
            });
        }
    }

    // Walls on the row lines.
    for (let r = r0; r <= r1 + 1; r++) {
        for (let c = c0; c <= c1; c++) {
            const above = r > r0 ? infoFor(c, r - 1) : null;
            const below = r <= r1 ? infoFor(c, r) : null;
            if (above && below && above.id === below.id) continue;
            const owner = below ?? above;
            const other = above && below ? above : null;
            wallRun(boxes, {
                axis: "z",
                centre: rowEdge(r, seed),
                from: colEdge(c, seed) - WALL / 2,
                to: colEdge(c + 1, seed) + WALL / 2,
                height: Math.max(owner.height, other ? other.height : 0) + WALL,
                albedo: owner.colour,
                material: MATERIAL.DIFFUSE,
                doorway: other !== null && hasDoor(c, r, 1, seed),
                edge: other === null,
            }, perches);
        }
    }

    // Lamps and props, per room, hung inside the room's biggest cell — the
    // centre of a merged room's bounding box can fall in the notch of an L,
    // which is somebody else's room or a wall.
    //
    // With `lamps` off the building keeps every lamp it would have had —
    // `room.lit` still says which rooms have one — but none of them is built.
    // The plan is the same plan; it is just that nobody turned the lights on.
    const roomList = [...rooms.values()];
    const switches = [];
    for (const info of roomList) {
        const widest = info.anchor.cell;

        if (info.lit && lampOn(info.id)) {
            const w = Math.min(2.2, Math.max(0.9, info.anchor.width * 0.18));
            const d = Math.min(2.2, Math.max(0.9, info.anchor.depth * 0.18));
            const power = LAMP_POWER;
            const panel = {
                min: { x: info.anchor.x - w, y: info.height - 0.12, z: info.anchor.z - d },
                max: { x: info.anchor.x + w, y: info.height - 0.02, z: info.anchor.z + d },
                albedo: [0, 0, 0],
                emissive: [info.tint[0] * power, info.tint[1] * power, info.tint[2] * power],
                material: MATERIAL.DIFFUSE,
                passable: true,
            };
            lights.push(panel);
            info.light = panel;
        }

        // La llave de la luz. Va pegada a una pared DE VERDAD: en una sala
        // fusionada tres de los cuatro lados de una celda pueden no tener
        // pared ninguna, y una placa flotando en mitad del aire no se lee
        // como un interruptor. Se prueban los cuatro lados desde uno elegido
        // por el hash, y se queda el primero que dé a otra sala.
        if (info.lit) {
            const sx0 = colEdge(widest.c, seed);
            const sx1 = colEdge(widest.c + 1, seed);
            const sz0 = rowEdge(widest.r, seed);
            const sz1 = rowEdge(widest.r + 1, seed);
            // A un cuarto de la pared y no en medio: en medio está la puerta.
            const lados = [
                { nx: 1, nz: 0, e: sx0, a: sz0 + (sz1 - sz0) * 0.27, c: widest.c - 1, r: widest.r },
                { nx: -1, nz: 0, e: sx1, a: sz0 + (sz1 - sz0) * 0.73, c: widest.c + 1, r: widest.r },
                { nx: 0, nz: 1, e: sz0, a: sx0 + (sx1 - sx0) * 0.73, c: widest.c, r: widest.r - 1 },
                { nx: 0, nz: -1, e: sz1, a: sx0 + (sx1 - sx0) * 0.27, c: widest.c, r: widest.r + 1 },
            ];
            const desde = Math.floor(hash(widest.c, widest.r, 71, seed) * 4) % 4;
            for (let k = 0; k < 4; k++) {
                const lado = lados[(desde + k) % 4];
                if (roomIdOf(lado.c, lado.r, seed) === info.id) continue;   // ahí no hay pared
                const encendida = lampOn(info.id);
                // La cara interior de la pared, y la placa saliendo de ella.
                const cara = lado.e + (lado.nx + lado.nz) * (WALL / 2);
                const fuera = cara + (lado.nx + lado.nz) * SWITCH_OUT;
                const ejeMin = Math.min(cara, fuera);
                const ejeMax = Math.max(cara, fuera);
                // `box` toma ARRAYS, no {x,y,z}. Pasarle objetos no da ningún
                // error: min[0] es undefined y la caja entera sale con las seis
                // coordenadas sin definir, invisible. Estuvo así una versión
                // entera porque la ronda que lo escribió no corrió la suite.
                const min = lado.nx !== 0
                    ? [ejeMin, SWITCH_HEIGHT - SWITCH_TALL, lado.a - SWITCH_W]
                    : [lado.a - SWITCH_W, SWITCH_HEIGHT - SWITCH_TALL, ejeMin];
                const max = lado.nx !== 0
                    ? [ejeMax, SWITCH_HEIGHT + SWITCH_TALL, lado.a + SWITCH_W]
                    : [lado.a + SWITCH_W, SWITCH_HEIGHT + SWITCH_TALL, ejeMax];
                boxes.push(box(min, max, {
                    albedo: SWITCH_PLATE,
                    emissive: encendida ? SWITCH_GLOW_ON : SWITCH_GLOW,
                    passable: true,
                }));
                switches.push({
                    id: info.id,
                    on: encendida,
                    // Hacia dónde mira la placa, que es el lado por el que se
                    // la puede tocar. Sin esto, «acercarse a la llave» incluye
                    // acercarse por detrás de la pared.
                    nx: lado.nx,
                    nz: lado.nz,
                    // El punto al que hay que acercarse: la cara de fuera.
                    x: lado.nx !== 0 ? fuera : lado.a,
                    y: SWITCH_HEIGHT,
                    z: lado.nz !== 0 ? fuera : lado.a,
                });
                break;
            }
        }

        if (info.prop > 0.55) {
            const w = 0.35 + (info.prop - 0.55) * 1.2;
            const h = Math.min(info.height - 0.9, 0.6 + info.prop * 1.8);
            const ox = (hash(widest.c, widest.r, 71, seed) - 0.5) * Math.max(0.2, info.anchor.width - 3.0);
            const oz = (hash(widest.c, widest.r, 73, seed) - 0.5) * Math.max(0.2, info.anchor.depth - 3.0);
            const shiny = hash(widest.c, widest.r, 79, seed) < 0.25;
            boxes.push(box(
                [info.anchor.x + ox - w, 0, info.anchor.z + oz - w],
                [info.anchor.x + ox + w, h, info.anchor.z + oz + w],
                {
                    albedo: shiny ? [0.95, 0.95, 0.96] : [0.60, 0.58, 0.55],
                    material: shiny ? MATERIAL.MIRROR : MATERIAL.DIFFUSE,
                },
            ));
            // Y sus cuatro esquinas, que son el otro sitio donde algo se queda
            // medio escondido: un borde del que asomar medio cuerpo.
            for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
                perches.push({
                    x: info.anchor.x + ox + sx * (w + 0.26),
                    z: info.anchor.z + oz + sz * (w + 0.26),
                    kind: "bloque",
                });
            }
        }
    }

    // Every lamp in the window is geometry: you can look at it, and it has to
    // be in the same place whichever window you are standing in. *Which* lamps
    // get sampled for direct light is a different question, answered per frame
    // by whoever is drawing, because that one depends on where the player is
    // and not on where the window happens to be centred.
    //
    // Keeping the two apart matters. The first version picked the nearest few
    // to the window's centre and only those became boxes, so two overlapping
    // windows disagreed about which lamps existed — the building was identical
    // but its lights moved as you walked.
    const middle = {
        x: (colEdge(centre.c, seed) + colEdge(centre.c + 1, seed)) / 2,
        z: (rowEdge(centre.r, seed) + rowEdge(centre.r + 1, seed)) / 2,
    };
    for (const panel of lights) boxes.push(panel);

    // Lo que no sale del plano: bengalas, puestas por quien juega. Entran por
    // aquí y no por fuera para que el tope de cajas las cuente a ellas también
    // — el shader tiene el sitio que tiene, lo haya puesto el generador o vos.
    //
    // Las que caen fuera de la ventana no se meten: ni se ven ni podrían
    // alumbrarte. Pero no se pierden, porque la lista de bengalas vive fuera
    // de la ventana y la sobrevive. Volvé y siguen encendidas.
    const x0 = colEdge(centre.c - radius, seed);
    const x1 = colEdge(centre.c + radius + 1, seed);
    const z0 = rowEdge(centre.r - radius, seed);
    const z1 = rowEdge(centre.r + radius + 1, seed);
    for (const item of extra) {
        const cx = (item.min.x + item.max.x) / 2;
        const cz = (item.min.z + item.max.z) / 2;
        if (cx < x0 || cx > x1 || cz < z0 || cz > z1) continue;
        boxes.push(item);
        if (item.emissive[0] + item.emissive[1] + item.emissive[2] > 0) lights.push(item);
    }

    if (boxes.length > MAX_BOXES) {
        throw new Error(`Las Salas: la ventana tiene ${boxes.length} cajas y el trazador admite ${MAX_BOXES}`);
    }

    return {
        boxes,
        // Every lamp in the window. The renderer picks the nearest few to the
        // player each frame; see `nearestLights`.
        lights,
        // Las llaves que hay en esta ventana, con la sala de cada una. Quien
        // juega lleva la cuenta de cuáles pulsó; aquí sólo están las que se
        // ven desde donde está parado.
        switches,
        // Marcos de puerta y esquinas de bloque: los sitios donde algo que se
        // asoma puede quedarse. Salen de la geometría al construirla, así que
        // no hay forma de que apunten a un sitio que no existe.
        perches,
        rooms: roomList,
        centre,
        radius,
        seed,
        middle,
        roomAt: (x, z) => roomIdOf(cellAt(x, z, seed).c, cellAt(x, z, seed).r, seed),
    };
}

// The lamps worth sampling from a given point: the nearest few. A lamp three
// rooms away through two walls lights nothing and costs a shadow ray per bounce
// per pixel, so the budget goes to the ones that can actually be seen.
export function nearestLights(lights, from, count = LIT_ROOMS) {
    return [...lights]
        .sort((a, b) => {
            const ax = (a.min.x + a.max.x) / 2 - from.x;
            const az = (a.min.z + a.max.z) / 2 - from.z;
            const bx = (b.min.x + b.max.x) / 2 - from.x;
            const bz = (b.min.z + b.max.z) / 2 - from.z;
            return (ax * ax + az * az) - (bx * bx + bz * bz);
        })
        .slice(0, count);
}

// A spawn worth opening on: the middle of a lit room near the origin, with
// nothing standing in it.
//
// The "with nothing standing in it" was not foresight. The first version asked
// only for light, and the nearest lit room had a cabinet in the middle of it —
// which is exactly where the middle of the room is. The demo opened with the
// player sealed inside a box, unable to take a step, and the symptom was that
// the W key did nothing.
export function spawnPoint(seed) {
    for (let ring = 0; ring < 8; ring++) {
        for (let r = -ring; r <= ring; r++) {
            for (let c = -ring; c <= ring; c++) {
                if (Math.max(Math.abs(c), Math.abs(r)) !== ring) continue;
                const info = roomInfo(roomIdOf(c, r, seed), seed);
                if (!info.lit || info.prop > 0.55) continue;
                return {
                    x: (colEdge(c, seed) + colEdge(c + 1, seed)) / 2,
                    y: 0,
                    z: (rowEdge(r, seed) + rowEdge(r + 1, seed)) / 2,
                };
            }
        }
    }
    return { x: 0, y: 0, z: 0 };
}

// The boxes as the shader wants them: four RGBA texels per box, one row each.
export const TEXELS_PER_BOX = 4;

export function packScene(boxes, into = null) {
    const data = into && into.length >= TEXELS_PER_BOX * 4 * boxes.length
        ? into
        : new Float32Array(TEXELS_PER_BOX * 4 * boxes.length);
    boxes.forEach((b, i) => {
        const at = i * TEXELS_PER_BOX * 4;
        data[at + 0] = b.min.x; data[at + 1] = b.min.y; data[at + 2] = b.min.z; data[at + 3] = b.material;
        data[at + 4] = b.max.x; data[at + 5] = b.max.y; data[at + 6] = b.max.z; data[at + 7] = 0;
        data[at + 8] = b.albedo[0]; data[at + 9] = b.albedo[1]; data[at + 10] = b.albedo[2]; data[at + 11] = 0;
        data[at + 12] = b.emissive[0]; data[at + 13] = b.emissive[1]; data[at + 14] = b.emissive[2]; data[at + 15] = 0;
    });
    return { data, width: TEXELS_PER_BOX, height: boxes.length };
}


// ----------------------------------------------------------------------------
// Bengalas
// ----------------------------------------------------------------------------

// Un cubito que emite, clavado en la superficie donde cayó el disparo. No es
// parte del plano: el plano se deduce de dónde estás, y esto se deduce de lo
// que hiciste. Por eso vive en una lista aparte y se vuelve a meter en cada
// ventana, en vez de salir del hash como todo lo demás.
// Una bengala es un emisor de área, y su tamaño decide dos cosas a la vez: lo
// que alumbra y lo RUIDOSA que es. A diez centímetros la estimación de luz
// directa es casi un rayo apuntando a un punto, así que la imagen salía con
// más ruido que dibujo —aspereza 0,018 contra un brillo medio de 0,011— y el
// filtro lo tapaba a manotazos. Eso es el borrón. Veintiséis centímetros dan
// ocho veces más luz y un cuarto del ruido relativo, sin tocar el filtro.
export const FLARE_SIZE = 0.26;
export const FLARE_POWER = 12;
export const FLARE_TINT = [1.0, 0.56, 0.22];
export const MAX_FLARES = 10;

export function makeFlare(point, normal, { power = FLARE_POWER, size = FLARE_SIZE, tint = FLARE_TINT } = {}) {
    // Despegada de la pared lo justo para que no quede medio enterrada en ella:
    // enterrada, la pared se come la mitad de su luz y la bengala alumbra el
    // doble hacia un lado que hacia el otro.
    const c = {
        x: point.x + normal.x * size * 1.05,
        y: point.y + normal.y * size * 1.05,
        z: point.z + normal.z * size * 1.05,
    };
    return {
        min: { x: c.x - size, y: c.y - size, z: c.z - size },
        max: { x: c.x + size, y: c.y + size, z: c.z + size },
        albedo: [0, 0, 0],
        emissive: [tint[0] * power, tint[1] * power, tint[2] * power],
        material: MATERIAL.DIFFUSE,
        passable: true,
    };
}

// Dónde cae un rayo lanzado desde el ojo: lo mismo que hace el trazador en la
// GPU, pero en JS, porque quien dispara una bengala es el juego y no el shader.
// Es el mismo test de rebanadas, y devuelve además la normal de la cara por la
// que entró, que es lo que dice hacia dónde queda despegada la bengala.
export function castRay(boxes, origin, direction, maxDist = 60) {
    let bestT = maxDist;
    let bestAxis = null;
    let bestSign = 1;
    for (const b of boxes) {
        let tmin = 0;
        let tmax = bestT;
        let axis = null;
        let sign = 1;
        let fuera = false;
        for (const k of ["x", "y", "z"]) {
            const d = direction[k];
            if (Math.abs(d) < 1e-9) {
                // Paralelo a este par de caras: o está dentro de la franja para
                // siempre, o no la toca nunca.
                if (origin[k] < b.min[k] || origin[k] > b.max[k]) { fuera = true; break; }
                continue;
            }
            const inv = 1 / d;
            let t1 = (b.min[k] - origin[k]) * inv;
            let t2 = (b.max[k] - origin[k]) * inv;
            let s = -1;
            if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
            if (t1 > tmin) { tmin = t1; axis = k; sign = s; }
            if (t2 < tmax) tmax = t2;
            if (tmin > tmax) { fuera = true; break; }
        }
        // axis en null es el rayo que arrancó ya dentro de la caja: no hay cara
        // de entrada que devolver, así que no cuenta como impacto.
        if (fuera || axis === null || tmin <= 1e-3 || tmin >= bestT) continue;
        bestT = tmin;
        bestAxis = axis;
        bestSign = sign;
    }
    if (bestAxis === null) return null;
    const normal = { x: 0, y: 0, z: 0 };
    normal[bestAxis] = bestSign;
    return {
        t: bestT,
        point: {
            x: origin.x + direction.x * bestT,
            y: origin.y + direction.y * bestT,
            z: origin.z + direction.z * bestT,
        },
        normal,
    };
}
