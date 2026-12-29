// Las Salas — the building, with nothing on screen.
//
// A plan drawn on an **irregular lattice**. The columns and rows are different
// widths, and a room may take several cells, so the result is rooms of
// genuinely different sizes and proportions — long galleries, square cabinets,
// L-shaped halls — rather than the grid of identical boxes this started as.
//
// Why a lattice at all and not a BSP tree, which is the usual way to get varied
// rooms: because every wall then lies on a lattice line, and two things fall
// out of that for free. A wall between two cells of the *same* room simply is
// not emitted, which is what makes a merged room read as one space. And the
// renderer's acceleration grid, which sorts boxes by where they are on the
// plan, stays perfectly aligned with the geometry it is sorting.
//
// Everything here is a pure function of the seed, so the same seed is the same
// building every time — learnable, and testable without a browser.

import { createRandom } from "../components/math/random.js";

export const WALL = 0.3;        // wall thickness
export const DOOR_WIDTH = 2.0;
export const DOOR_HEIGHT = 2.3;

// Cell sizes are drawn from this range, which is what makes one room a corridor
// and the next a hall.
export const MIN_CELL = 4.2;
export const MAX_CELL = 9.0;

// Ceiling heights, per room. A low room next to a tall one is the cheapest way
// to make a building feel built rather than generated, and it costs the tracer
// nothing: light simply has further to fall.
const MIN_HEIGHT = 2.7;
const MAX_HEIGHT = 4.6;

// What a surface is made of, as the shader reads it.
export const MATERIAL = { DIFFUSE: 0, MIRROR: 1 };

// The renderer traces every box in a cell for every ray, so this is the budget
// the building has to fit in. Checked when the level is built rather than left
// to show up as the far half of the world quietly missing.
//
// It used to be 96, which an irregular plan does not fit in. Raising it is only
// affordable *because* of the acceleration grid: a ray tests the few boxes in
// the cells it crosses, so the total stopped being what every ray pays.
export const MAX_BOXES = 176;

// How many rooms get a lamp. Each light costs a shadow ray per bounce per
// pixel, so this is a performance decision and not a dressing one. Named apart
// from the shader's own ceiling (tracer.js) because they answer different
// questions, and because making level.js import it would be a cycle.
export const LIT_ROOMS = 7;

const ROOM_COLORS = [
    [0.70, 0.20, 0.17],   // rojo
    [0.21, 0.52, 0.29],   // verde
    [0.22, 0.34, 0.68],   // azul
    [0.70, 0.56, 0.17],   // ocre
    [0.52, 0.22, 0.58],   // violeta
    [0.17, 0.54, 0.56],   // turquesa
    [0.64, 0.33, 0.20],   // teja
    [0.30, 0.44, 0.24],   // oliva
];

const FLOOR_COLOR = [0.55, 0.53, 0.50];
const CEILING_COLOR = [0.42, 0.41, 0.39];

const LIGHT_COLORS = [
    [1.00, 0.86, 0.62],
    [0.66, 0.80, 1.00],
    [1.00, 0.72, 0.52],
    [0.74, 1.00, 0.82],
    [0.92, 0.78, 1.00],
];

const box = (min, max, { albedo = FLOOR_COLOR, emissive = [0, 0, 0], material = MATERIAL.DIFFUSE, passable = false } = {}) => ({
    min: { x: min[0], y: min[1], z: min[2] },
    max: { x: max[0], y: max[1], z: max[2] },
    albedo, emissive, material, passable,
});

// --- The lattice ----------------------------------------------------------

// Edge positions for one axis: `cells` spans of random width, centred on zero.
function lattice(cells, random) {
    const widths = [];
    for (let i = 0; i < cells; i++) widths.push(MIN_CELL + random() * (MAX_CELL - MIN_CELL));
    const total = widths.reduce((sum, w) => sum + w, 0);
    const edges = [-total / 2];
    for (const w of widths) edges.push(edges[edges.length - 1] + w);
    return edges;
}

// --- Rooms, by merging cells ---------------------------------------------

// Union-find, which is the whole of "these cells are one room now".
function makeUnion(count) {
    const parent = Array.from({ length: count }, (_, i) => i);
    const find = (i) => {
        while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
        return i;
    };
    return { find, union: (a, b) => { parent[find(a)] = find(b); } };
}

// Merges neighbouring cells into bigger rooms, capped so the plan keeps a mix
// of sizes instead of collapsing into one hall.
function mergeRooms(cells, random, { maxCells = 3 } = {}) {
    // Drawn per plan, so one building is mostly small rooms and the next has
    // two or three halls in it.
    const share = 0.3 + random() * 0.3;
    const count = cells * cells;
    const union = makeUnion(count);
    const size = new Array(count).fill(1);

    const pairs = [];
    for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
            if (c + 1 < cells) pairs.push([r * cells + c, r * cells + c + 1]);
            if (r + 1 < cells) pairs.push([r * cells + c, (r + 1) * cells + c]);
        }
    }
    // Shuffled, so which cells join is not a function of their index order.
    for (let i = pairs.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
    }

    let merges = Math.floor(count * share);
    for (const [a, b] of pairs) {
        if (merges <= 0) break;
        const ra = union.find(a);
        const rb = union.find(b);
        if (ra === rb) continue;
        if (size[ra] + size[rb] > maxCells) continue;
        union.union(ra, rb);
        size[union.find(a)] = size[ra] + size[rb];
        merges--;
    }
    return union;
}

// --- Doorways -------------------------------------------------------------

// A spanning tree over the *rooms*, so every room is reachable, plus a few
// extra doors so the plan is a building and not a maze with one route through.
function connectRooms(cells, roomOf, random, extraDoors) {
    // Every place two different rooms meet is a possible doorway.
    const candidates = [];
    for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
            const here = roomOf(r * cells + c);
            if (c + 1 < cells && roomOf(r * cells + c + 1) !== here) {
                candidates.push({ key: `v:${c}:${r}`, a: here, b: roomOf(r * cells + c + 1) });
            }
            if (r + 1 < cells && roomOf((r + 1) * cells + c) !== here) {
                candidates.push({ key: `h:${c}:${r}`, a: here, b: roomOf((r + 1) * cells + c) });
            }
        }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }

    // Kruskal: take an edge whenever it joins two parts that were not joined.
    const ids = [...new Set(candidates.flatMap((e) => [e.a, e.b]))];
    const index = new Map(ids.map((id, i) => [id, i]));
    const union = makeUnion(ids.length);
    const open = new Set();
    const spare = [];
    for (const edge of candidates) {
        const a = union.find(index.get(edge.a));
        const b = union.find(index.get(edge.b));
        if (a === b) { spare.push(edge); continue; }
        union.union(a, b);
        open.add(edge.key);
    }
    for (let i = 0; i < extraDoors && i < spare.length; i++) open.add(spare[i].key);
    return open;
}

// --- Walls ----------------------------------------------------------------

// One stretch of wall, solid or with a doorway punched through it. A doorway is
// the pieces either side plus the lintel over the top — which is also why the
// player's collision ignores boxes above head height, or the lintel is a wall.
function wallRun(out, { axis, centre, from, to, height, albedo, material, doorway }) {
    const half = WALL / 2;
    const push = (a0, a1, y0, y1) => {
        if (a1 - a0 < 1e-4 || y1 - y0 < 1e-4) return;
        if (axis === "x") out.push(box([centre - half, y0, a0], [centre + half, y1, a1], { albedo, material }));
        else out.push(box([a0, y0, centre - half], [a1, y1, centre + half], { albedo, material }));
    };

    if (!doorway || to - from < DOOR_WIDTH + 0.6) { push(from, to, 0, height); return; }

    const mid = (from + to) / 2;
    push(from, mid - DOOR_WIDTH / 2, 0, height);
    push(mid + DOOR_WIDTH / 2, to, 0, height);
    // The lintel, from the top of the opening to the top of the wall. The two
    // sides can be rooms of different heights, so the wall runs to the taller.
    push(mid - DOOR_WIDTH / 2, mid + DOOR_WIDTH / 2, DOOR_HEIGHT, height);
}

// --- The building ---------------------------------------------------------

export function buildComplex({ cells = 4, seed = 20261229, extraDoors = 3 } = {}) {
    const random = createRandom(seed);
    const colEdges = lattice(cells, random);
    const rowEdges = lattice(cells, random);
    const union = mergeRooms(cells, random);
    const roomOf = (cell) => union.find(cell);

    // Room records, keyed by their union-find root.
    const rooms = new Map();
    for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
            const id = roomOf(r * cells + c);
            if (!rooms.has(id)) {
                rooms.set(id, { id, cells: [], height: 0, colour: null, light: null });
            }
            rooms.get(id).cells.push({ c, r });
        }
    }
    // Deterministic order: a Map iterates in insertion order, which depends on
    // the scan above and not on the hashing, so this is reproducible.
    const roomList = [...rooms.values()];
    roomList.forEach((room, i) => {
        room.height = MIN_HEIGHT + random() * (MAX_HEIGHT - MIN_HEIGHT);
        room.colour = ROOM_COLORS[i % ROOM_COLORS.length];
        // Bounds of the room on the plan, for its light and its spawn point.
        room.minX = Math.min(...room.cells.map((cell) => colEdges[cell.c]));
        room.maxX = Math.max(...room.cells.map((cell) => colEdges[cell.c + 1]));
        room.minZ = Math.min(...room.cells.map((cell) => rowEdges[cell.r]));
        room.maxZ = Math.max(...room.cells.map((cell) => rowEdges[cell.r + 1]));
        room.area = room.cells.length;

        // A point guaranteed to be *inside* the room: the middle of its
        // roomiest cell. The bounding box centre is not that — a merged room
        // can be L-shaped, and the centre of an L's bounding box is in the
        // notch, which is somebody else's room or a wall. Hanging the lamp
        // there put it inside a wall, which is a dark room with a glowing
        // rectangle embedded in the plaster next door.
        const widest = room.cells.reduce((best, cell) => {
            const area = (colEdges[cell.c + 1] - colEdges[cell.c]) * (rowEdges[cell.r + 1] - rowEdges[cell.r]);
            return area > best.area ? { cell, area } : best;
        }, { cell: room.cells[0], area: -1 }).cell;
        room.anchor = {
            x: (colEdges[widest.c] + colEdges[widest.c + 1]) / 2,
            z: (rowEdges[widest.r] + rowEdges[widest.r + 1]) / 2,
            width: colEdges[widest.c + 1] - colEdges[widest.c],
            depth: rowEdges[widest.r + 1] - rowEdges[widest.r],
        };
    });

    const open = connectRooms(cells, roomOf, random, extraDoors);
    const boxes = [];
    const lights = [];

    const spanX = [colEdges[0], colEdges[cells]];
    const spanZ = [rowEdges[0], rowEdges[cells]];
    const tallest = Math.max(...roomList.map((room) => room.height));

    // Floor: one slab under everything. The renderer pulls boxes this big out
    // of the acceleration grid and tests them once per ray.
    boxes.push(box([spanX[0] - WALL, -WALL, spanZ[0] - WALL], [spanX[1] + WALL, 0, spanZ[1] + WALL],
        { albedo: FLOOR_COLOR }));

    // Ceilings: one per cell, at its room's height. Per cell rather than per
    // room because a merged room can be L-shaped, and an L is not a box.
    for (let r = 0; r < cells; r++) {
        for (let c = 0; c < cells; c++) {
            const room = rooms.get(roomOf(r * cells + c));
            boxes.push(box(
                [colEdges[c] - WALL / 2, room.height, rowEdges[r] - WALL / 2],
                [colEdges[c + 1] + WALL / 2, room.height + WALL, rowEdges[r + 1] + WALL / 2],
                { albedo: CEILING_COLOR },
            ));
        }
    }

    // One room is panelled in mirror: a real reflection of a room you cannot
    // see from where you are is the thing people recognise on sight.
    const mirrorRoom = roomList[Math.floor(random() * roomList.length)].id;

    // Walls along Z, at every column line.
    for (let c = 0; c <= cells; c++) {
        for (let r = 0; r < cells; r++) {
            const left = c > 0 ? roomOf(r * cells + c - 1) : null;
            const right = c < cells ? roomOf(r * cells + c) : null;
            if (left !== null && right !== null && left === right) continue;   // same room: no wall
            const owner = rooms.get(right ?? left);
            const other = left !== null && right !== null ? rooms.get(left) : null;
            const isMirror = owner.id === mirrorRoom && other !== null;
            wallRun(boxes, {
                axis: "x",
                centre: colEdges[c],
                from: rowEdges[r] - WALL / 2,
                to: rowEdges[r + 1] + WALL / 2,
                height: Math.max(owner.height, other ? other.height : 0) + WALL,
                albedo: isMirror ? [0.93, 0.94, 0.96] : owner.colour,
                material: isMirror ? MATERIAL.MIRROR : MATERIAL.DIFFUSE,
                doorway: other !== null && open.has(`v:${c - 1}:${r}`),
            });
        }
    }

    // Walls along X, at every row line.
    for (let r = 0; r <= cells; r++) {
        for (let c = 0; c < cells; c++) {
            const above = r > 0 ? roomOf((r - 1) * cells + c) : null;
            const below = r < cells ? roomOf(r * cells + c) : null;
            if (above !== null && below !== null && above === below) continue;
            const owner = rooms.get(below ?? above);
            const other = above !== null && below !== null ? rooms.get(above) : null;
            wallRun(boxes, {
                axis: "z",
                centre: rowEdges[r],
                from: colEdges[c] - WALL / 2,
                to: colEdges[c + 1] + WALL / 2,
                height: Math.max(owner.height, other ? other.height : 0) + WALL,
                albedo: owner.colour,
                material: MATERIAL.DIFFUSE,
                doorway: other !== null && open.has(`h:${c}:${r - 1}`),
            });
        }
    }

    // Lights: the biggest rooms get one, sized to them, and the rest stay dark
    // and are lit by what spills through their doorways. A building where every
    // room is lit the same has no depth to it, and a dark room seen from a
    // bright one is most of what makes this worth tracing.
    const lit = [...roomList].sort((a, b) => b.area - a.area || a.id - b.id).slice(0, LIT_ROOMS);
    lit.forEach((room, i) => {
        const tint = LIGHT_COLORS[i % LIGHT_COLORS.length];
        const cx = room.anchor.x;
        const cz = room.anchor.z;
        // Sized to the room, within reason: a hall gets a bigger panel, which
        // also softens its shadows, because a wider lamp has a wider penumbra.
        const w = Math.min(2.2, Math.max(0.9, room.anchor.width * 0.18));
        const d = Math.min(2.2, Math.max(0.9, room.anchor.depth * 0.18));
        const power = 7.0;
        const panel = {
            min: { x: cx - w, y: room.height - 0.12, z: cz - d },
            max: { x: cx + w, y: room.height - 0.02, z: cz + d },
            albedo: [0, 0, 0],
            emissive: [tint[0] * power, tint[1] * power, tint[2] * power],
            material: MATERIAL.DIFFUSE,
            passable: true,
        };
        boxes.push(panel);
        lights.push(panel);
        room.light = panel;
    });

    // Something to cast shadows on. Without anything standing on it, a floor is
    // just a floor.
    const props = Math.min(8, roomList.length);
    // Spawn in a *lit* room near the middle. The first version just took the
    // room nearest the origin, which on this plan was a one-cell room with no
    // lamp and one door: the demo opened on a black screen.
    const spawnCandidates = roomList.filter((room) => room.light);
    const spawnRoom = (spawnCandidates.length > 0 ? spawnCandidates : roomList).reduce((best, room) => {
        const d = Math.hypot(room.anchor.x, room.anchor.z);
        return d < best.d ? { room, d } : best;
    }, { room: roomList[0], d: Infinity }).room;

    for (let i = 0; i < props; i++) {
        const room = roomList[Math.floor(random() * roomList.length)];
        if (room === spawnRoom) continue;
        const w = 0.35 + random() * 0.5;
        const h = 0.5 + random() * Math.min(1.8, room.height - 1.0);
        const x = room.anchor.x + (random() - 0.5) * Math.max(0.2, room.anchor.width - 2.6);
        const z = room.anchor.z + (random() - 0.5) * Math.max(0.2, room.anchor.depth - 2.6);
        const shiny = random() < 0.25;
        boxes.push(box([x - w, 0, z - w], [x + w, h, z + w], {
            albedo: shiny ? [0.95, 0.95, 0.96] : [0.60, 0.58, 0.55],
            material: shiny ? MATERIAL.MIRROR : MATERIAL.DIFFUSE,
        }));
    }

    if (boxes.length > MAX_BOXES) {
        throw new Error(`Las Salas: el edificio tiene ${boxes.length} cajas y el trazador admite ${MAX_BOXES}`);
    }

    return {
        boxes,
        lights,
        rooms: roomList,
        cells,
        span: Math.max(spanX[1] - spanX[0], spanZ[1] - spanZ[0]),
        tallest,
        spawn: { x: spawnRoom.anchor.x, y: 0, z: spawnRoom.anchor.z },
        bounds: {
            minX: spanX[0] + 0.6, maxX: spanX[1] - 0.6,
            minZ: spanZ[0] + 0.6, maxZ: spanZ[1] - 0.6,
        },
        doorways: open.size,
        // Which room a point is in, for the HUD.
        roomAt(x, z) {
            for (const room of roomList) {
                for (const cell of room.cells) {
                    if (x >= colEdges[cell.c] && x <= colEdges[cell.c + 1]
                        && z >= rowEdges[cell.r] && z <= rowEdges[cell.r + 1]) {
                        return roomList.indexOf(room) + 1;
                    }
                }
            }
            return 0;
        },
    };
}

// The boxes as the shader wants them: four RGBA texels per box, one row each.
// Uniform arrays would be the obvious place for this, but
// MAX_FRAGMENT_UNIFORM_VECTORS is 4096 on this desktop and as low as 224 on a
// phone, and a building does not fit in 224 anywhere.
export const TEXELS_PER_BOX = 4;

export function packScene(boxes) {
    const data = new Float32Array(TEXELS_PER_BOX * 4 * boxes.length);
    boxes.forEach((b, i) => {
        const at = i * TEXELS_PER_BOX * 4;
        data[at + 0] = b.min.x; data[at + 1] = b.min.y; data[at + 2] = b.min.z; data[at + 3] = b.material;
        data[at + 4] = b.max.x; data[at + 5] = b.max.y; data[at + 6] = b.max.z; data[at + 7] = 0;
        data[at + 8] = b.albedo[0]; data[at + 9] = b.albedo[1]; data[at + 10] = b.albedo[2]; data[at + 11] = 0;
        data[at + 12] = b.emissive[0]; data[at + 13] = b.emissive[1]; data[at + 14] = b.emissive[2]; data[at + 15] = 0;
    });
    return { data, width: TEXELS_PER_BOX, height: boxes.length };
}
