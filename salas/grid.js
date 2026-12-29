// A uniform grid over the building, so a ray stops testing walls it is nowhere
// near.
//
// Before this, every ray tested every box — all 59 of them, for the primary ray
// and again for each shadow ray at each bounce. That is the simplest thing that
// works and it is quadratic in the worst way: double the building and you
// double the cost of every pixel, whether or not the new half is behind you.
//
// The fix is the oldest one in ray tracing. Chop the world into cells, write
// down which boxes touch which cell, and then walk the ray cell by cell with a
// DDA — the same line-stepping algorithm Bresenham used for pixels — testing
// only what is in the cell you are currently in. The moment the nearest hit so
// far is inside the current cell, nothing in a later cell can be nearer, so you
// stop.
//
// Why a grid and not a BVH: the building is *already* a grid. Rooms on a
// lattice, walls on the lattice lines. A structure that matches the data costs
// nothing to build, has no tree to descend, and its traversal is a dozen lines
// of arithmetic with no stack — which matters, because GLSL ES 1.0 has no
// recursion and no dynamic arrays to fake one with.
//
// One wrinkle a plain grid handles badly, and this one does not. The floor and
// the ceiling are each a single slab covering the whole complex, so they land
// in *every* cell: a ray crossing three cells tests them three times, and they
// were half of everything a cell held. Splitting them per room does not help —
// one tile in each of its cells is the same one box per cell.
//
// So a box whose footprint covers most of the grid is pulled out into a short
// list tested once per ray, before the walk starts. That is the usual two-level
// answer, and here it takes the average cell from 4.3 boxes to 2.4.

// Cells across the window, per axis. Finer cells hold fewer boxes but take more
// steps to cross; this came out of measuring, not taste — see the README. It
// went from 8 to 16 when the building became endless: the streaming window is
// about three times the area the old fixed plan was, so 8×8 cells had grown to
// 5.6 m and were holding nine boxes each.
export const GRID_CELLS = 16;

// Ceilings the shader's loops need as compile-time constants. Both are checked
// when the grid is built, so going over shows up as a clear error rather than
// as the far half of a room quietly missing.
// Kept tight on purpose. These bound the shader's inner loops, and their
// product is how many box tests the compiler must be prepared to emit — some
// WebGL 1 drivers unroll a constant-bounded loop rather than branch, and a
// 48×28 version is 1344 unrolled slab tests in one shader.
export const MAX_CELL_BOXES = 20;
export const MAX_CELL_STEPS = 32;

// Boxes too big for the grid to sort usefully, tested once per ray instead of
// once per cell. Few by nature: a building has a floor and a ceiling.
export const MAX_BIG_BOXES = 8;

// Builds the grid for a list of boxes. Pure: no GL, no textures, just numbers,
// which is why it can be tested without a browser.
export function buildGrid(boxes, { cells = GRID_CELLS, margin = 0.5, bigShare = 0.4 } = {}) {
    // The grid has to cover everything, including the outer walls.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const b of boxes) {
        minX = Math.min(minX, b.min.x); maxX = Math.max(maxX, b.max.x);
        minZ = Math.min(minZ, b.min.z); maxZ = Math.max(maxZ, b.max.z);
    }
    minX -= margin; minZ -= margin;
    maxX += margin; maxZ += margin;

    // Square cells, so one `cellSize` drives the whole traversal and the DDA
    // does not need a per-axis size.
    const cellSize = Math.max(maxX - minX, maxZ - minZ) / cells;
    const origin = { x: minX, z: minZ };

    const buckets = Array.from({ length: cells * cells }, () => []);
    const clampCell = (v) => Math.max(0, Math.min(cells - 1, v));
    const big = [];

    boxes.forEach((box, index) => {
        // The cells the box's footprint overlaps. Only XZ: the grid is a plan
        // of the building, and a ray going up through a cell meets the same
        // walls as one going along it.
        const c0 = clampCell(Math.floor((box.min.x - origin.x) / cellSize));
        const c1 = clampCell(Math.floor((box.max.x - origin.x) / cellSize));
        const r0 = clampCell(Math.floor((box.min.z - origin.z) / cellSize));
        const r1 = clampCell(Math.floor((box.max.z - origin.z) / cellSize));

        // A box across most of the plan sorts nothing: it would be in nearly
        // every cell, so a ray would test it once per cell it crossed instead
        // of once. Those go in the short list that is tested once per ray.
        const covered = (c1 - c0 + 1) * (r1 - r0 + 1);
        if (covered >= bigShare * cells * cells && big.length < MAX_BIG_BOXES) {
            big.push(index);
            return;
        }
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) buckets[r * cells + c].push(index);
        }
    });

    const biggest = buckets.reduce((most, list) => Math.max(most, list.length), 0);
    if (biggest > MAX_CELL_BOXES) {
        throw new Error(`Las Salas: una celda de la rejilla tiene ${biggest} cajas y el trazador admite ${MAX_CELL_BOXES}`);
    }

    // Two textures: one cell per texel saying where its list starts and how
    // long it is, and one flat list of box indices they point into.
    const cellData = new Float32Array(cells * cells * 4);
    const indices = [];
    buckets.forEach((list, i) => {
        cellData[i * 4 + 0] = indices.length;
        cellData[i * 4 + 1] = list.length;
        for (const index of list) indices.push(index);
    });

    // The index list travels as a 2D texture because a 1D one does not exist;
    // the width is arbitrary and only has to stay under MAX_TEXTURE_SIZE.
    const indexWidth = Math.min(64, Math.max(1, indices.length));
    const indexHeight = Math.max(1, Math.ceil(indices.length / indexWidth));
    const indexData = new Float32Array(indexWidth * indexHeight * 4);
    indices.forEach((value, i) => { indexData[i * 4] = value; });

    // The big list travels as a uniform array: a handful of floats needs no
    // texture, and a uniform array can be walked by a loop counter, which is
    // all GLSL ES 1.0 allows anyway.
    const bigData = new Float32Array(MAX_BIG_BOXES);
    big.forEach((index, i) => { bigData[i] = index; });

    const occupancy = indices.length / (cells * cells);
    return {
        cells, cellSize, origin,
        big, bigData, bigCount: big.length,
        cellData, cellWidth: cells, cellHeight: cells,
        indexData, indexWidth, indexHeight,
        entries: indices.length,
        biggestCell: biggest,
        // What the grid is worth, before a single ray is fired: the average
        // cell holds this many boxes instead of all of them, plus the few in
        // the big list that every ray pays for once.
        averageCell: occupancy,
    };
}
