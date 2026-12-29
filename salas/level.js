// Las Salas — the building, with nothing on screen.
//
// A grid of rooms joined by doorways, built out of axis-aligned boxes and
// nothing else. That is not a simplification, it is the point: the renderer
// that goes with this traces rays against boxes analytically, so a world made
// of boxes is a world it can light exactly rather than approximately. Walls,
// floor, ceiling, lintels, pillars and the light panels themselves are all the
// same primitive.
//
// Everything here is a pure function of the seed, so the same seed is the same
// building every time — learnable, and testable without a browser.
//
// The layout is a maze: a random spanning tree over the grid, so every room is
// reachable from every other, plus a few extra doorways knocked through so it
// is a *complex* rather than one long corridor. A spanning tree alone gives
// exactly one path between any two rooms, which reads as a maze; the extra
// doors are what make it read as a building.

import { createRandom } from "../components/math/random.js";

export const ROOM = 7.0;        // inside size of a room, in metres
export const WALL = 0.32;       // wall thickness
export const HEIGHT = 3.2;      // floor to ceiling
export const PITCH = ROOM + WALL;

export const DOOR_WIDTH = 2.0;
export const DOOR_HEIGHT = 2.3;

// What a surface is made of, as the shader reads it.
export const MATERIAL = { DIFFUSE: 0, MIRROR: 1 };

// The renderer traces every box for every ray, so this is the budget the
// building has to fit in. Checked when the level is built rather than left to
// show up as the far half of the world quietly missing.
export const MAX_BOXES = 96;

// Room hues. Strong colours on purpose: bounced light carries the colour of
// what it bounced off, and that is the single most recognisable thing a path
// tracer does that a rasteriser does not. Pale walls would hide it.
const ROOM_COLORS = [
    [0.72, 0.18, 0.16],   // rojo
    [0.20, 0.52, 0.28],   // verde
    [0.22, 0.34, 0.68],   // azul
    [0.70, 0.56, 0.16],   // ocre
    [0.52, 0.22, 0.58],   // violeta
    [0.18, 0.54, 0.56],   // turquesa
];

const NEUTRAL = [0.62, 0.60, 0.57];
const TRIM = [0.40, 0.39, 0.37];

// Light colours, warm and cool, so two lights in neighbouring rooms meet in a
// doorway and the split is visible on the floor.
const LIGHT_COLORS = [
    [1.00, 0.86, 0.62],
    [0.66, 0.80, 1.00],
    [1.00, 0.72, 0.52],
    [0.74, 1.00, 0.82],
];

const box = (min, max, { albedo = NEUTRAL, emissive = [0, 0, 0], material = MATERIAL.DIFFUSE, passable = false } = {}) => ({
    min: { x: min[0], y: min[1], z: min[2] },
    max: { x: max[0], y: max[1], z: max[2] },
    albedo, emissive, material, passable,
});

// Where room (col, row) sits. The grid is centred on the origin so the player
// spawns in the middle of the world rather than in a corner of it.
export function roomCentre(col, row, cells) {
    const span = cells * PITCH;
    return {
        x: (col + 0.5) * PITCH - span / 2,
        z: (row + 0.5) * PITCH - span / 2,
    };
}

// --- The maze ------------------------------------------------------------

// Randomised depth-first search: the standard way to get a spanning tree whose
// corridors wander instead of fanning out from one point. Returns the set of
// open doorways as "col,row,dir" keys, dir 0 = east, 1 = south.
function carve(cells, random, extraDoors) {
    const open = new Set();
    const seen = new Set();
    const key = (c, r) => `${c},${r}`;
    const stack = [[0, 0]];
    seen.add(key(0, 0));

    while (stack.length > 0) {
        const [c, r] = stack[stack.length - 1];
        const neighbours = [];
        if (c + 1 < cells && !seen.has(key(c + 1, r))) neighbours.push([c + 1, r, `${c},${r},0`]);
        if (c - 1 >= 0 && !seen.has(key(c - 1, r))) neighbours.push([c - 1, r, `${c - 1},${r},0`]);
        if (r + 1 < cells && !seen.has(key(c, r + 1))) neighbours.push([c, r + 1, `${c},${r},1`]);
        if (r - 1 >= 0 && !seen.has(key(c, r - 1))) neighbours.push([c, r - 1, `${c},${r - 1},1`]);

        if (neighbours.length === 0) { stack.pop(); continue; }
        const [nc, nr, door] = neighbours[Math.floor(random() * neighbours.length)];
        open.add(door);
        seen.add(key(nc, nr));
        stack.push([nc, nr]);
    }

    // Extra doorways: a spanning tree has exactly one route between any two
    // rooms, which feels like a maze. A handful of loops makes it a building.
    const candidates = [];
    for (let c = 0; c < cells; c++) {
        for (let r = 0; r < cells; r++) {
            if (c + 1 < cells && !open.has(`${c},${r},0`)) candidates.push(`${c},${r},0`);
            if (r + 1 < cells && !open.has(`${c},${r},1`)) candidates.push(`${c},${r},1`);
        }
    }
    for (let i = 0; i < extraDoors && candidates.length > 0; i++) {
        open.add(candidates.splice(Math.floor(random() * candidates.length), 1)[0]);
    }
    return open;
}

// --- Walls ---------------------------------------------------------------

// One wall segment, with or without a hole in it. A doorway is three boxes:
// the piece either side and the lintel over the top — which is also why the
// player's collision has to ignore boxes above head height, or the lintel is a
// wall.
function wallSegment(out, { axis, centre, from, to, albedo, material, doorway }) {
    const half = WALL / 2;
    const push = (a0, a1) => {
        if (a1 - a0 < 1e-4) return;
        if (axis === "x") out.push(box([centre - half, 0, a0], [centre + half, HEIGHT, a1], { albedo, material }));
        else out.push(box([a0, 0, centre - half], [a1, HEIGHT, centre + half], { albedo, material }));
    };

    if (!doorway) { push(from, to); return; }

    const mid = (from + to) / 2;
    const left = mid - DOOR_WIDTH / 2;
    const right = mid + DOOR_WIDTH / 2;
    push(from, left);
    push(right, to);

    // The lintel: above the opening, the full width of it.
    if (axis === "x") {
        out.push(box([centre - half, DOOR_HEIGHT, left], [centre + half, HEIGHT, right], { albedo, material }));
    } else {
        out.push(box([left, DOOR_HEIGHT, centre - half], [right, HEIGHT, centre + half], { albedo, material }));
    }
}

// --- The building --------------------------------------------------------

export function buildComplex({ cells = 3, seed = 20261229, extraDoors = 3 } = {}) {
    const random = createRandom(seed);
    const span = cells * PITCH;
    const half = span / 2;
    const open = carve(cells, random, extraDoors);

    const boxes = [];
    const lights = [];

    // Floor and ceiling, one slab each. Neutral, so the colour on them is
    // light that arrived from somewhere else rather than paint.
    boxes.push(box([-half, -WALL, -half], [half, 0, half], { albedo: [0.55, 0.53, 0.50] }));
    boxes.push(box([-half, HEIGHT, -half], [half, HEIGHT + WALL, half], { albedo: TRIM }));

    const hueOf = (col, row) => ROOM_COLORS[(col * 2 + row * 3) % ROOM_COLORS.length];

    // One room is panelled in mirror, which is the other thing people recognise
    // on sight: a real reflection of a room you cannot see from where you are.
    const mirrorCol = Math.floor(random() * cells);
    const mirrorRow = Math.floor(random() * cells);

    // Walls running along Z, at every x boundary.
    for (let i = 0; i <= cells; i++) {
        const x = i * PITCH - half - WALL / 2 + WALL / 2;
        for (let r = 0; r < cells; r++) {
            const z0 = r * PITCH - half;
            const z1 = z0 + PITCH;
            const inner = i > 0 && i < cells;
            const doorway = inner && open.has(`${i - 1},${r},0`);
            const owner = i === cells ? cells - 1 : i;
            const isMirror = inner && owner === mirrorCol && r === mirrorRow;
            wallSegment(boxes, {
                axis: "x", centre: i * PITCH - half, from: z0, to: z1,
                albedo: isMirror ? [0.92, 0.93, 0.95] : hueOf(owner, r),
                material: isMirror ? MATERIAL.MIRROR : MATERIAL.DIFFUSE,
                doorway,
            });
            void x;
        }
    }

    // Walls running along X, at every z boundary.
    for (let j = 0; j <= cells; j++) {
        for (let c = 0; c < cells; c++) {
            const x0 = c * PITCH - half;
            const x1 = x0 + PITCH;
            const inner = j > 0 && j < cells;
            const doorway = inner && open.has(`${c},${j - 1},1`);
            const owner = j === cells ? cells - 1 : j;
            wallSegment(boxes, {
                axis: "z", centre: j * PITCH - half, from: x0, to: x1,
                albedo: hueOf(c, owner),
                material: MATERIAL.DIFFUSE,
                doorway,
            });
        }
    }

    // Ceiling panels. Not every room: a building where every room is lit the
    // same is a building with no depth to it, and a dark room seen through a
    // doorway from a bright one is most of what makes this worth tracing.
    let colour = 0;
    for (let c = 0; c < cells; c++) {
        for (let r = 0; r < cells; r++) {
            if ((c + r) % 2 === 1 && !(c === 1 && r === 1)) continue;
            const centre = roomCentre(c, r, cells);
            const tint = LIGHT_COLORS[colour++ % LIGHT_COLORS.length];
            const w = 1.5;
            const panel = {
                min: { x: centre.x - w, y: HEIGHT - 0.12, z: centre.z - w },
                max: { x: centre.x + w, y: HEIGHT - 0.02, z: centre.z + w },
                albedo: [0, 0, 0],
                emissive: [tint[0] * 7.5, tint[1] * 7.5, tint[2] * 7.5],
                material: MATERIAL.DIFFUSE,
                passable: true,
            };
            boxes.push(panel);
            lights.push(panel);
        }
    }

    // A few things to cast shadows on each other. Without something standing on
    // it, a floor is just a floor.
    const props = Math.min(7, cells * cells - 2);
    for (let i = 0; i < props; i++) {
        const c = Math.floor(random() * cells);
        const r = Math.floor(random() * cells);
        if (c === Math.floor(cells / 2) && r === Math.floor(cells / 2)) continue;  // keep the spawn clear
        const centre = roomCentre(c, r, cells);
        const w = 0.35 + random() * 0.45;
        const h = 0.5 + random() * 1.5;
        const ox = (random() - 0.5) * (ROOM - 2.4);
        const oz = (random() - 0.5) * (ROOM - 2.4);
        boxes.push(box(
            [centre.x + ox - w, 0, centre.z + oz - w],
            [centre.x + ox + w, h, centre.z + oz + w],
            { albedo: random() < 0.25 ? [0.95, 0.95, 0.96] : NEUTRAL,
              material: random() < 0.25 ? MATERIAL.MIRROR : MATERIAL.DIFFUSE },
        ));
    }

    if (boxes.length > MAX_BOXES) {
        throw new Error(`Las Salas: el edificio tiene ${boxes.length} cajas y el trazador admite ${MAX_BOXES}`);
    }

    const middle = roomCentre(Math.floor(cells / 2), Math.floor(cells / 2), cells);
    return {
        boxes,
        lights,
        cells,
        span,
        spawn: { x: middle.x, y: 0, z: middle.z },
        bounds: { minX: -half + 0.5, maxX: half - 0.5, minZ: -half + 0.5, maxZ: half - 0.5 },
        doorways: open.size,
    };
}

// The boxes as the shader wants them: four RGBA texels per box, one row each.
// Uniform arrays would be the obvious place for this, but
// MAX_FRAGMENT_UNIFORM_VECTORS is 4096 on this desktop and as low as 224 on a
// phone, and a building does not fit in 224 anywhere. A texture has no such
// limit.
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
