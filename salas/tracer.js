// Las Salas — the renderer. This is the part that answers "ray tracing".
//
// Nothing here rasterises. There are no triangles, no depth buffer and no
// shading model being approximated: for every pixel the shader fires a ray out
// of the eye, finds what it hits, and then keeps going — bouncing off what it
// found, asking the lights whether they can see that point, and bouncing again.
// The light in the image is light that actually travelled a path from a lamp to
// the camera, which is where "path tracer" comes from.
//
// What that buys, and what no amount of rasteriser trickery gives you for free:
//
//   - **Soft shadows.** The lamps are rectangles, not points. A shadow ray aims
//     at a random spot on the panel each sample, so a shadow edge is soft in
//     proportion to how big the lamp looks from there — sharp under a small
//     one, diffuse under a wide one. Nobody tuned that; it falls out.
//   - **Colour bleeding.** A ray that bounces off a red wall carries red to
//     wherever it lands next. Stand in a doorway between the red room and the
//     green one and the floor between them splits down the middle.
//   - **Ambient occlusion**, in the literal sense: a corner is darker because
//     fewer of the rays leaving it escape to find a lamp.
//   - **Real reflections.** The mirrored wall reflects the room behind you,
//     including the parts of it off screen, because the reflected ray is traced
//     like any other. A screen-space reflection cannot do that by definition.
//
// The price is noise. One sample per pixel is one random path, and the average
// of one sample is a very rough guess. The fix is time: the result is averaged
// into a float buffer frame after frame, so standing still converges to a clean
// image in about a second, and moving shows the rough one. That is not a
// shortcut around real-time ray tracing — it is how real-time ray tracing
// works, minus the hardware denoiser.
//
// Everything is traced against axis-aligned boxes with the slab method, which
// is exact and about twenty flops. A building is boxes, so there is no mesh,
// no BVH and no triangle test anywhere in here. The obvious next step, if the
// building got big, is a grid or a BVH: every ray currently tests every box.

// Compile-time ceilings. The loops have to have constant bounds in GLSL ES 1.0,
// so these are the maxima; `uBoxCount` and `uBounces` cut them short at run
// time, which is what makes the quality sliders free. The box ceiling is the
// world's to choose — it is a budget on how much building is resident at once,
// not on the shader — so it comes from there rather than being declared twice
// and drifting.
import { MAX_BOXES } from "./world.js";
import { MAX_CELL_BOXES, MAX_CELL_STEPS, MAX_BIG_BOXES } from "./grid.js";

// A partir de qué rebote entra la ruleta rusa. Los primeros no: son los que
// más pesan en la imagen y los que menos ruido toleran. El número salió de
// medir, no de elegir: entrando en el 1 va un 41 % más rápido pero la imagen
// queda un 10 % más ruidosa a igualdad de tiempo, así que ahí ya no es gratis
// sino un cambio de calidad por velocidad. Entrando en el 2 son 20 % más de
// fotogramas con el mismo ruido a los mismos segundos.
// Cuantas cajas hay para figuras. Van por uniformes y no por la escena: una
// sola caja que se mueve obligaria a rehacer textura, rejilla y empaquetado
// cada fotograma —4,5 ms en un telefono— para mover una caja; por uniformes
// cuesta un test de caja mas por rayo y ya esta.
//
// Son tres por sombra y tres sombras: una caja baja, un torso desplazado hacia
// donde se asoma —una caja alineada a los ejes no puede inclinarse, asi que la
// inclinacion se hace a escalones— y la barra de los ojos, que es la unica que
// brilla. Por eso el color y la emision van por caja y no por figura.
export const FIGURE_BOXES = 9;

export const RR_FIRST_BOUNCE = 2;
// Y entre qué valores se acota la probabilidad de sobrevivir. El tope de abajo
// evita la mota blanca: sin él, un camino casi muerto que sobrevive se
// multiplica por un número enorme y deja un píxel ardiendo que no se va con
// ninguna cantidad de muestras. El de arriba es para que la ruleta ahorre algo
// incluso en superficies claras.
export const RR_MIN_SURVIVAL = "0.08";
export const RR_MAX_SURVIVAL = "0.95";

export const MAX_LIGHTS = 8;
export const MAX_BOUNCES = 6;
// Lamps sampled for direct light per bounce, at each end of the trade. These
// are *compile-time* constants, baked into two separate programs, and that is
// the whole point: a loop bounded by a uniform does not skip the work. Measured
// under a software rasteriser, asking for one sample inside a loop written for
// four cost exactly what four cost — it runs every iteration and masks the ones
// it does not want, because that is cheaper than branching per pixel. Baking
// the bound in means the compiler can see there is one, and delete the rest.
export const MOVING_LIGHT_SAMPLES = 1;
export const STILL_LIGHT_SAMPLES = 4;

// La camara, declarada una sola vez para los dos shaders. Los dos tienen que
// verla igual: el pase de presentacion dibuja el halo de las chispas encima de
// lo que trazo el primero, asi que una diferencia entre las dos listas pone el
// halo a un lado de donde esta la chispa. Escritas por separado, mantenerlas
// en sincronia es trabajo manual que nadie recuerda hacer.
const CAMERA_UNIFORMS = `
uniform vec2  uResolution;
uniform vec3  uCamPos;
uniform vec3  uCamForward;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform float uTanHalfFov;
uniform float uAspect;`;

export const traceFragment = (LIGHT_SAMPLES) => `
precision highp float;

varying vec2 vUv;

${CAMERA_UNIFORMS}

uniform sampler2D uScene;      // 4 texels per box: min+mat, max, albedo, emissive
uniform vec2  uSceneSize;
uniform float uBoxCount;

// The acceleration grid: a plan of the building chopped into square cells, one
// texel per cell saying where that cell's list of boxes starts and how long it
// is, plus the flat list those point into.
uniform sampler2D uCells;
uniform sampler2D uIndices;
uniform vec2  uGridOrigin;
uniform vec2  uGridDims;
uniform float uCellSize;
uniform vec2  uIndexDims;
uniform float uUseGrid;        // 0 = probar todas las cajas, para comparar
// Boxes too big for the grid to sort — the floor and the ceiling — tested once
// per ray rather than once per cell crossed.
uniform float uBigBoxes[${MAX_BIG_BOXES}];
uniform float uBigCount;

uniform vec3  uLightMin[${MAX_LIGHTS}];
uniform vec3  uLightMax[${MAX_LIGHTS}];
uniform vec3  uLightColor[${MAX_LIGHTS}];
uniform int   uLightCount;
// Cuántas de las luces de arriba son chispas de una ráfaga. Van siempre las
// primeras, y lo unico que las distingue es que ademas de alumbrar se ven: una
// luz puntual no aparece en la imagen por si sola, porque no hay nada que un
// rayo pueda chocar donde esta. Esto le pinta el halo.
uniform int   uSparkCount;
// La ruleta rusa, conmutable. No es un ajuste de calidad: la imagen a la que
// converge es la misma encendida que apagada, y poder apagarla es lo que
// permite comprobar justamente eso en vez de declararlo.
uniform float uRoulette;

// Las figuras. Sus cajas, el color y la emision de cada una, y cuantas valen
// ahora mismo. Van por uniformes y no por la escena: moverlas ahi costaria
// rehacer textura, rejilla y empaquetado enteros en cada fotograma.
uniform vec3  uFigMin[${FIGURE_BOXES}];
uniform vec3  uFigMax[${FIGURE_BOXES}];
uniform vec3  uFigAlbedo[${FIGURE_BOXES}];
uniform vec3  uFigEmissive[${FIGURE_BOXES}];
uniform int   uFigCount;

// La linterna. Va con el jugador, así que no es geometría de la escena: no se
// ve la bombilla, se ve lo que alumbra.
uniform vec3  uTorchPos;
uniform vec3  uTorchDir;
uniform vec3  uTorchColor;      // negro = apagada
uniform vec2  uTorchCone;       // x = coseno del cono interior, y = del exterior
uniform float uTorchRadius;

uniform sampler2D uHistory;
uniform float uBlend;          // 1 = replace, 1/n = running average
uniform float uFrame;
uniform float uBounces;
// --- La cola ---------------------------------------------------------------
//
// Cortar el camino al rebote N tira toda la luz que necesitaba N+1 rebotes, y
// eso no es poco: con 2 rebotes falta el 11 % de la luz de la sala, y con 1 el
// 25 %. Pero lo que falta NO es arbitrario. En un interior difuso cada rebote
// devuelve una fraccion fija de lo que quedaba —el albedo medio por el factor
// de forma— asi que la luz que falta es una serie geometrica. Medido en este
// edificio: 24,7 %, 10,9 %, 3,8 %, 1,5 % tras uno, dos, tres y cuatro rebotes,
// con razon ~0,4 entre terminos.
//
// Una serie geometrica tiene suma cerrada. Asi que en vez de trazar los
// rebotes que faltan se estima lo que habrian traido: la luz recogida en el
// ultimo vertice por un factor. Un rayo menos y casi la misma luz.
//
// Lo que esto NO reproduce es DONDE cae esa luz: la reparte como estaba
// repartida la del ultimo rebote en vez de donde habria ido. En un interior
// difuso, donde la luz multiple ya viene de todas partes y es casi uniforme,
// eso se nota poco; en una sala con un espejo enorme o una fuente muy
// direccional se notaria.
uniform float uTail;
// La otra mitad de la cola, y la que de verdad importa: una irradiancia de
// fondo. La luz que ha rebotado tres veces ya viene de todas partes a la vez
// —eso es lo que significa difusa— asi que llega CASI IGUAL a todas las caras,
// incluidas las que no ven ninguna lampara. La parte proporcional no puede
// reponerla ahi: multiplica por cero. Medido, subir solo la proporcional hasta
// devolver el 100 % de la luz EMPEORA la imagen, porque aclara lo que ya
// estaba claro y deja el rincon igual de negro.
uniform vec3  uTailAmbient;
uniform vec3  uSky;
// 0 off, 1 face normal, 2 albedo, 3 distance, 4 direct light only, 6 cost. A ray tracer
// that comes out black has a dozen plausible causes and they all look the same;
// being able to ask "what did the ray hit" separates geometry from shading in
// one frame.
uniform float uDebug;

// Cuánto de la luz que llega a un espejo se dispersa en vez de reflejarse.
const float MIRROR_SHEEN = 0.05;
const float EPS = 0.002;
const float INF = 1.0e9;
const float PI = 3.14159265359;
const float INV_PI = 0.31830988618;

// --- Random ---------------------------------------------------------------
// No bitwise operators in GLSL ES 1.0, so the usual integer hashes are out.
// These are the float ones (Hoskins): enough decorrelation for Monte Carlo,
// and the averaging hides what is left.

float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

// --- El azar ---------------------------------------------------------------
//
// Ruido blanco para casi todo. Cada muestra de cada pixel, un numero
// independiente.
float gWhite;
vec2 gPixel;
float rand() {
    gWhite += 1.0;
    // El indice mueve LAS DOS componentes del hash, y no solo una. Moviendo
    // solo la x, dos llamadas seguidas —que es como se pide una direccion—
    // comparten la y, y lo que sale son pares menos repartidos de lo que
    // deberian: medido, chi2 de 302 en una rejilla de 16x16 contra un ideal de
    // 255. Moviendo las dos, 252.
    return hash12(gPixel + vec2(gWhite * 113.7, uFrame * 0.7919 + gWhite * 57.31));
}

// Y para DOS decisiones, numeros repartidos en vez de al azar.
//
// Las muestras de un pixel no tienen por que ser independientes entre si. Si
// en vez de caer donde quieran se reparten por el intervalo, el mismo numero
// de rayos deja menos error — integrar con puntos repartidos siempre fue mejor
// que con puntos al azar. El azar solo estaba ahi para que dos pixeles vecinos
// no eligieran el mismo camino y la estructura se viera, y eso se consigue
// igual con un desplazamiento propio de cada pixel.
//
// Cada dimension lleva su desplazamiento (ruido blanco, fijo en el tiempo) mas
// un avance por un irracional con el numero de muestra. Avanzar por un
// irracional reparte la secuencia para CUALQUIER n, no solo para potencias de
// dos, que importa porque aqui n crece de uno en uno mientras mirás.
//
// SOLO dos parejas, y cada una con su propio avance. El primer intento las
// reparto todas con dos irracionales alternados, y eso emparejó dimensiones:
// la que elige lampara y la que elige el punto sobre ella avanzaban lo mismo
// cada fotograma, asi que algunas combinaciones de lampara y sitio salian
// siempre y otras nunca. No se veia como ruido, se veia como que el brillo
// converge a otro numero — medido, un 0,6 % de mas. Un sesgo es peor que el
// ruido que quita: el ruido se va solo con muestras y el sesgo no.
//
// El avance llega calculado desde la CPU y no como uFrame * alfa, porque a los
// pocos miles de muestras un float de 32 bits que ya vale seis mil no tiene
// decimales que dar.
uniform vec4 uJitter;
float spread(float dim, float paso) {
    return fract(hash12(gPixel + vec2(dim * 113.7, dim * 57.31)) + paso);
}

// --- Scene ----------------------------------------------------------------

vec4 sceneTexel(float row, float col) {
    return texture2D(uScene, vec2((col + 0.5) / uSceneSize.x, (row + 0.5) / uSceneSize.y));
}

// The slab method: clip the ray against the three pairs of parallel planes and
// see whether anything is left. Division by a zero component gives infinity,
// which compares correctly, so a ray exactly parallel to a face needs no case
// of its own.
bool slab(vec3 ro, vec3 invDir, vec3 bmin, vec3 bmax, out float tNear, out vec3 lo) {
    vec3 t0 = (bmin - ro) * invDir;
    vec3 t1 = (bmax - ro) * invDir;
    lo = min(t0, t1);
    vec3 hi = max(t0, t1);
    tNear = max(max(lo.x, lo.y), lo.z);
    float tFar = min(min(hi.x, hi.y), hi.z);
    return tFar >= max(tNear, 0.0);
}

// Which of the three slabs produced the entry point is which face was hit, and
// the face's outward normal points back along the ray.
vec3 faceNormal(vec3 lo, vec3 rd) {
    vec3 pick = step(lo.yzx, lo.xyz) * step(lo.zxy, lo.xyz);
    return -sign(rd) * pick;
}

// Box tests spent on this pixel. Only read by the cost view, but counted
// always: a counter that is only correct when you are looking at it is a
// counter that lies the first time you need it.
float gTests;

float boxIndexAt(float slot) {
    float width = uIndexDims.x;
    return texture2D(uIndices, vec2(
        (mod(slot, width) + 0.5) / width,
        (floor(slot / width) + 0.5) / uIndexDims.y)).r;
}

vec2 cellListAt(vec2 cell) {
    return texture2D(uCells, vec2(
        (cell.x + 0.5) / uGridDims.x,
        (cell.y + 0.5) / uGridDims.y)).rg;
}

// Una caja contra el rayo, y se queda con ella si es la mas cercana hasta
// ahora. Estaba escrito tres veces —sin rejilla, cajas grandes, y dentro de
// cada celda— y es el bucle mas interno del trazador entero: cambiarlo en dos
// de los tres sitios deja un edificio que se ve distinto segun por donde pase
// el rayo, que es la clase de fallo que no se encuentra mirando.
//
// Va por inout y no devolviendo una estructura porque GLSL ES 1.0 no las
// tiene comodas, y los tres sitios ya llevaban estas tres variables delante.
bool testBox(vec3 ro, vec3 invDir, float row, inout float bestT, inout float bestRow, inout vec3 bestLo) {
    vec4 a = sceneTexel(row, 0.0);
    vec4 b = sceneTexel(row, 1.0);
    gTests += 1.0;
    float tNear;
    vec3 lo;
    if (!slab(ro, invDir, a.xyz, b.xyz, tNear, lo)) return false;
    if (tNear <= EPS || tNear >= bestT) return false;
    bestT = tNear; bestRow = row; bestLo = lo;
    return true;
}

// One traversal for both questions a ray asks. The anyHit flag is the
// difference between "what is the nearest thing" and "is there anything at
// all", and a shadow ray only ever asks the second, so it stops at the first
// wall instead of sorting the rest of the building.
//
// With the grid off it is the old loop over every box, kept so the two can be
// compared at run time — a speedup you cannot switch off is a speedup you are
// taking on trust.
bool traverse(vec3 ro, vec3 rd, float maxDist, bool anyHit,
              out float bestT, out vec3 bestLo, out float bestRow) {
    vec3 invDir = 1.0 / rd;
    bestT = maxDist;
    bestRow = -1.0;
    bestLo = vec3(0.0);

    if (uUseGrid < 0.5) {
        for (int i = 0; i < ${MAX_BOXES}; i++) {
            if (float(i) >= uBoxCount) break;
            float row = float(i);
            if (testBox(ro, invDir, row, bestT, bestRow, bestLo) && anyHit) return true;
        }
        return bestRow >= 0.0;
    }

    // The few boxes that span most of the plan, paid for once. Leaving them in
    // the grid meant testing the floor again in every cell the ray crossed.
    for (int i = 0; i < ${MAX_BIG_BOXES}; i++) {
        if (float(i) >= uBigCount) break;
        float row = uBigBoxes[i];
        if (testBox(ro, invDir, row, bestT, bestRow, bestLo) && anyHit) return true;
    }

    // --- DDA through the grid ---
    // A component of exactly zero would make the step along that axis infinite
    // and the cell index walk off in a direction the ray is not going; nudging
    // it keeps the arithmetic finite and the answer the same.
    vec2 dir = rd.xz;
    if (abs(dir.x) < 1.0e-7) dir.x = 1.0e-7;
    if (abs(dir.y) < 1.0e-7) dir.y = 1.0e-7;

    vec2 local = ro.xz - uGridOrigin;
    vec2 cell = floor(local / uCellSize);
    vec2 stepDir = sign(dir);
    vec2 invDir2 = 1.0 / dir;
    // Distance along the ray to the next cell boundary on each axis, and how
    // much further each later one is.
    vec2 tMax = (((cell + max(stepDir, 0.0)) * uCellSize) - local) * invDir2;
    vec2 tDelta = abs(vec2(uCellSize) * invDir2);

    for (int step = 0; step < ${MAX_CELL_STEPS}; step++) {
        if (cell.x < 0.0 || cell.y < 0.0 || cell.x >= uGridDims.x || cell.y >= uGridDims.y) break;

        float tExit = min(tMax.x, tMax.y);
        vec2 list = cellListAt(cell);

        for (int k = 0; k < ${MAX_CELL_BOXES}; k++) {
            if (float(k) >= list.y) break;
            float row = boxIndexAt(list.x + float(k));
            if (testBox(ro, invDir, row, bestT, bestRow, bestLo) && anyHit) return true;
        }

        // The whole point: once the nearest hit so far lies inside the cell we
        // are standing in, nothing in a cell further along the ray can beat it.
        if (bestRow >= 0.0 && bestT <= tExit) break;
        if (tExit >= maxDist) break;

        if (tMax.x < tMax.y) { cell.x += stepDir.x; tMax.x += tDelta.x; }
        else { cell.y += stepDir.y; tMax.y += tDelta.y; }
    }
    return bestRow >= 0.0;
}

// Nearest hit, with the surface it belongs to. Only the geometry is read while
// searching — two texels a box — and the material is fetched once, after, for
// the box that won.
// Las figuras, probadas aparte de la escena. No estan en la rejilla ni en la
// textura: esas describen un edificio que no se mueve, y rehacerlas cada
// fotograma para mover tres cajas costaria mas que probarlas a mano en cada
// rayo. Son tres tests de caja; la rejilla ahorra cientos.
bool figureHit(vec3 ro, vec3 rd, float maxT, out float bestT, out vec3 bestLo,
               out vec3 bestAlbedo, out vec3 bestEmissive) {
    bool hit = false;
    bestT = maxT;
    vec3 invDir = 1.0 / rd;
    for (int i = 0; i < ${FIGURE_BOXES}; i++) {
        if (i >= uFigCount) break;
        float t;
        vec3 lo;
        gTests += 1.0;
        if (slab(ro, invDir, uFigMin[i], uFigMax[i], t, lo) && t > 0.0 && t < bestT) {
            bestT = t;
            bestLo = lo;
            // El color y la emision se cogen aqui dentro, con el indice del
            // bucle: en GLSL ES 1.0 un uniforme solo se indexa asi.
            bestAlbedo = uFigAlbedo[i];
            bestEmissive = uFigEmissive[i];
            hit = true;
        }
    }
    return hit;
}

bool traceScene(vec3 ro, vec3 rd, out float bestT, out vec3 normal,
                out vec3 albedo, out vec3 emissive, out float material) {
    vec3 bestLo;
    float bestRow;
    bool edificio = traverse(ro, rd, INF, false, bestT, bestLo, bestRow);

    // Y las figuras, si alguna esta mas cerca que la pared de detras. Probarlas
    // despues y no antes es lo que la deja quedar tapada por una puerta.
    float ht;
    vec3 hlo;
    vec3 hAlbedo;
    vec3 hEmissive;
    if (uFigCount > 0 && figureHit(ro, rd, edificio ? bestT : INF, ht, hlo, hAlbedo, hEmissive)) {
        bestT = ht;
        normal = faceNormal(hlo, rd);
        albedo = hAlbedo;
        emissive = hEmissive;
        material = 0.0;
        return true;
    }

    if (!edificio) return false;
    normal = faceNormal(bestLo, rd);
    material = sceneTexel(bestRow, 0.0).w;
    albedo = sceneTexel(bestRow, 2.0).rgb;
    emissive = sceneTexel(bestRow, 3.0).rgb;
    return true;
}

// A shadow ray only has to answer yes or no.
bool occluded(vec3 ro, vec3 rd, float maxDist) {
    float t;
    vec3 lo;
    float row;
    if (traverse(ro, rd, maxDist, true, t, lo, row)) return true;
    // Una figura tapa la luz como cualquier otra cosa. Sin esto no tiene
    // sombra, y algo sin sombra se lee como pegado encima de la imagen.
    float ht;
    vec3 hlo;
    vec3 ha;
    vec3 he;
    return uFigCount > 0 && figureHit(ro, rd, maxDist, ht, hlo, ha, he);
}

// --- Sampling -------------------------------------------------------------

// Cosine-weighted, because a diffuse surface scatters in proportion to the
// cosine anyway: sampling with the same shape means the weight cancels and the
// throughput is just the albedo.
vec3 cosineHemisphere(vec3 n, float u1, float u2) {
    float r = sqrt(u1);
    float phi = 6.28318530718 * u2;
    vec3 up = abs(n.y) < 0.999 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 t = normalize(cross(up, n));
    vec3 b = cross(n, t);
    return normalize(t * (r * cos(phi)) + b * (r * sin(phi)) + n * sqrt(max(0.0, 1.0 - u1)));
}

// Next-event estimation: rather than hope a bounce wanders into a lamp, aim at
// one. A random point on each panel, a shadow ray to see whether it is visible,
// and the geometry term for how much of the sky that panel covers from here.
// Without this, a room lit by a small panel is almost entirely noise.
//
// Every panel is sampled, not one picked at random. Picking one and scaling by
// the count is unbiased and half the rays, and it was the first version — but
// with five panels and only one of them lit the room you were standing in, four
// samples in five came back zero and the fifth came back five times too bright.
// That is a 200% relative error per sample, and 175 frames of averaging still
// left the walls visibly grainy. Sampling them all costs four more shadow rays
// and removes that variance outright.
// The torch: a cone of light that travels with the player.
//
// It is a point source, not an area one, so there is nothing to choose between
// and nothing to importance-sample: one shadow ray, every time, and the direct
// light it gives is almost noiseless. That is the opposite of the ceiling
// lamps, and it is why a dark building with a torch converges faster than a lit
// one — what is noisy here is the light that has *bounced*, and that is dark
// enough that the noise does not show.
//
// The lamp sits a little below and to the side of the eye rather than exactly
// at it. Exactly at the eye, every surface you can see is lit and no shadow is
// ever visible, because each one hides behind the thing that casts it; the
// offset is small enough to read as a hand-held torch and big enough to put an
// edge on things.
vec3 torchLight(vec3 p, vec3 n, vec3 torchPos, vec3 torchDir, bool clearLine) {
    if (dot(uTorchColor, uTorchColor) <= 0.0) return vec3(0.0);

    // A point on a small disc, not the exact centre, which is what gives the
    // shadow a penumbra instead of a hard cut.
    vec3 side = normalize(cross(torchDir, vec3(0.0, 1.0, 0.0)) + vec3(1.0e-4));
    vec3 lift = cross(side, torchDir);
    float angle = rand() * 6.2831853;
    float reach = sqrt(rand()) * uTorchRadius;
    vec3 lp = torchPos + (side * cos(angle) + lift * sin(angle)) * reach;

    vec3 toTorch = lp - p;
    float dist2 = dot(toTorch, toTorch);
    float dist = sqrt(max(dist2, 1.0e-6));
    toTorch /= dist;
    // Inverse square, but not below a metre and a half. A real torch has a
    // reflector and a bulb with a size, so it does not keep getting brighter
    // the closer you push it; a true point source does, and walking up to a
    // wall blew the whole beam to white.
    dist2 = max(dist2, 2.25);

    float cosSurface = dot(n, toTorch);
    if (cosSurface <= 0.0) return vec3(0.0);

    // How far off the beam's axis this point lies. Smoothstep between the two
    // cosines is the soft rim of the beam; a hard edge reads as a stencil
    // rather than as a torch.
    float alongBeam = dot(torchDir, -toTorch);
    float cone = smoothstep(uTorchCone.y, uTorchCone.x, alongBeam);
    if (cone <= 0.0) return vec3(0.0);

    // clearLine says the way back to the torch is already known to be open:
    // it is the path this ray came down, traced a moment ago, run backwards.
    // That happens when every bounce so far has been a mirror, and it is the
    // case that matters — see trace() for why a shadow ray would get it wrong.
    if (!clearLine && occluded(p + n * EPS, toTorch, dist - 2.0 * EPS)) return vec3(0.0);

    return uTorchColor * cone * cosSurface / dist2;
}

vec3 sampleLights(vec3 p, vec3 n, vec3 torchPos, vec3 torchDir, bool clearLine) {
    // La linterna primero: es una sola y siempre aporta, así que no entra en
    // el sorteo de las lámparas ni se divide por su promedio.
    vec3 torch = torchLight(p, n, torchPos, torchDir, clearLine);

    // Direct light, by sampling ONE lamp instead of every one.
    //
    // Sampling them all is correct and was what this did, but it costs a shadow
    // ray per lamp per bounce per pixel, and measurement said those rays were
    // about four fifths of the frame. Picking one uniformly at random is the
    // obvious fix and the wrong one: it was tried, and the noise was unusable,
    // because a lamp in the next room through two doorways got picked as often
    // as the one overhead.
    //
    // What makes one ray work is picking *proportionally to how much each lamp
    // could contribute*. That estimate costs no ray at all — it is the same
    // arithmetic the full version did anyway, minus the occlusion — and
    // dividing the result by the probability of the pick makes it an unbiased
    // estimator of the sum. Over many samples it converges to exactly what
    // testing every lamp gives.

    // Pass one: what each lamp would contribute with nothing in the way. A
    // lamp below the horizon of the surface, or above a panel that faces down,
    // contributes exactly zero and is ruled out here for free.
    float weight[${MAX_LIGHTS}];
    float totalWeight = 0.0;
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
        weight[i] = 0.0;
        if (i >= uLightCount) break;
        vec3 lmin = uLightMin[i];
        vec3 lmax = uLightMax[i];
        vec3 toLight = (lmin + lmax) * 0.5 - p;
        float dist2 = max(dot(toLight, toLight), 1.0e-4);
        toLight *= inversesqrt(dist2);

        float cosSurface = dot(n, toLight);
        // The panel's normal points straight down, and the direction *from* the
        // panel to the surface is -toLight, so the cosine at the light is
        // dot((0,-1,0), -toLight) = +toLight.y. Getting this sign backwards
        // makes every direct sample zero, which looks exactly like a scene with
        // no lights in it rather than like a bug.
        //
        // Salvo las chispas de una rafaga, que no son paneles de techo sino
        // puntos: emiten en todas las direcciones. Con la regla del panel una
        // chispa solo alumbraba lo que tuviera debajo, y media sala se quedaba
        // a oscuras con una luz flotando en medio.
        bool spark = i < uSparkCount;
        float cosLight = spark ? 1.0 : toLight.y;
        if (cosSurface <= 0.0 || cosLight <= 0.0) continue;

        float area = (lmax.x - lmin.x) * (lmax.z - lmin.z);
        float power = dot(uLightColor[i], vec3(0.2126, 0.7152, 0.0722));
        weight[i] = power * area * cosSurface * cosLight / dist2;
        totalWeight += weight[i];
    }
    if (totalWeight <= 0.0) return torch;

    // Pass two: pick a lamp, cast one ray at it, uLightSamples times over.
    // The estimate used the panel's centre and the sample uses a random point
    // on it, which only makes the probabilities slightly less apt — it does not
    // bias the result, because what is divided out is the probability actually
    // used.
    //
    // How many is not a quality dial with a right answer. Measured at equal
    // wall-clock time, one sample and sampling every lamp came out within 5 %
    // of each other: one sample buys about twice the frames and pays about 1.4
    // times the noise per frame. What differs is *which* of the two you want.
    // While the camera moves the accumulated image is thrown away anyway, so
    // frames are everything and the noise lasts one frame. Standing still,
    // nobody is waiting on frames and the noise is all there is to see. So
    // there are two programs, one with this baked to 1 and one to 4, and the
    // renderer draws with whichever matches what the camera is doing.
    vec3 total = vec3(0.0);
    for (int s = 0; s < ${LIGHT_SAMPLES}; s++) {
        float pick = min(rand(), 0.999999) * totalWeight;
        float running = 0.0;

        // Pase dos, parte A: elegir una luz y reunir sus numeros. Aqui no se
        // traza nada. El bucle recorre indices, y en una GPU los pixeles de un
        // mismo grupo eligen luces distintas, asi que el cuerpo se ejecuta en
        // todos los indices que alguno de ellos haya elegido. Un rayo de
        // sombra metido aqui dentro se paga una vez por cada luz que alguien
        // del grupo pidio, no una por muestra: con dos luces no se nota y con
        // ocho —una rafaga— el fotograma se cae por un precipicio. Medido:
        // 5,6 fotogramas por segundo contra 0,8.
        vec3 toLight = vec3(0.0);
        vec3 emission = vec3(0.0);
        float dist = 0.0;
        float contribution = 0.0;

        for (int i = 0; i < ${MAX_LIGHTS}; i++) {
            if (i >= uLightCount) break;
            running += weight[i];
            if (weight[i] <= 0.0 || pick > running) continue;

            vec3 lmin = uLightMin[i];
            vec3 lmax = uLightMax[i];
            bool spark = i < uSparkCount;
            // A different point on the underside of the panel each sample,
            // which is what makes the shadow edge soft rather than hard. Una
            // chispa es una esfera chica y emite en redondo, asi que se
            // muestrea en cualquiera de sus tres ejes, no solo en la cara de
            // abajo.
            vec3 lp = spark
                ? vec3(mix(lmin.x, lmax.x, rand()), mix(lmin.y, lmax.y, rand()), mix(lmin.z, lmax.z, rand()))
                : vec3(mix(lmin.x, lmax.x, rand()), lmin.y, mix(lmin.z, lmax.z, rand()));
            vec3 away = lp - p;
            float dist2 = dot(away, away);
            float d = sqrt(dist2);
            away /= d;

            float cosSurface = dot(n, away);
            float cosLight = spark ? 1.0 : away.y;
            if (cosSurface <= 0.0 || cosLight <= 0.0) break;

            float area = spark
                ? (lmax.x - lmin.x) * (lmax.y - lmin.y)
                : (lmax.x - lmin.x) * (lmax.z - lmin.z);
            // Una chispa recien disparada esta a medio metro del ojo, y a esa
            // distancia una fuente casi puntual le mete un 1/d^2 enorme a todo
            // lo que tenga delante y deja la sala lavada de blanco. El mismo
            // tope de cerca que lleva la linterna, por el mismo motivo: por
            // debajo de medio metro una luz puntual deja de ser un modelo util.
            float near = spark ? 0.25 : 1.0e-4;
            float geometry = cosSurface * cosLight * area / max(dist2, near);
            float prob = weight[i] / totalWeight;

            toLight = away;
            dist = d;
            emission = uLightColor[i];
            contribution = geometry * INV_PI / prob;
            break;
        }

        // Parte B: el rayo de sombra, fuera del bucle. Uno por muestra, cueste
        // lo que cueste la escena y haya las luces que haya.
        if (contribution > 0.0 && !occluded(p + n * EPS, toLight, dist - 2.0 * EPS)) {
            total += emission * contribution;
        }
    }
    return torch + total / float(${LIGHT_SAMPLES});
}


// --- The path -------------------------------------------------------------

// --- Detalle de superficie ---
//
// Una pared pintada de un color plano se lee como una caja de ese color, no
// como una pared. Lo que la vuelve pared es lo pequeno: la junta entre dos
// paneles, el zocalo, la mancha de humedad.
//
// Nada de esto es una textura cargada. Son cajas alineadas a los ejes, asi que
// las dos coordenadas de la cara SON dos de las coordenadas del mundo, y el
// patron sale de ellas con unas pocas cuentas. Un edificio infinito no puede
// permitirse un atlas; esto no ocupa un solo byte y vale para cualquier sala
// que el hash invente manana.
//
// Y se aplica DESPUES de quitar el ruido, no dentro del trazador. El filtro se
// guia por normales y profundidad: delante de una pared lisa todos los pixeles
// son el mismo pixel para el, asi que repartiria las juntas por la pared entera
// hasta dejarlas en un gris. El detalle no tiene ruido que quitar — es una
// formula, no una muestra — asi que no pasa por el filtro. Es la misma razon
// por la que el halo de una chispa se dibuja al final.
float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// 0 justo en la junta, 1 lejos de ella. En metros, para que una junta mida lo
// mismo en una sala de cuatro metros que en una de dieciseis.
//
// px es cuanto mide un pixel sobre esta superficie, en metros. Sin el, una
// junta de dos centimetros vista desde diez metros es mas fina que un pixel y
// sale PUNTEADA: cada pixel cae a un lado o al otro de la linea segun el azar
// del encuadre. Es el aliasing de siempre, y la cura es la de siempre: la
// junta nunca se dibuja mas fina que un pixel, y cuando el patron entero ya no
// cabe en varios pixeles se desvanece en vez de centellear. Un mipmap hace
// esto mismo; aqui no hay textura que mipmapear, asi que se hace a mano.
float joint(float x, float period, float width, float px) {
    float w = max(width, px * 1.2);
    float f = fract(x / period);
    float d = min(f, 1.0 - f) * period;
    float line = smoothstep(0.0, w, d);
    float fade = smoothstep(1.5 * px, 5.0 * px, period);
    return mix(1.0, line, fade);
}

float surfaceDetail(vec3 p, vec3 n, float px) {
    // El techo no lleva nada, y eso no es pereza: ahi viven los paneles de luz,
    // y una junta cruzando una lampara se lee como una grieta en la lampara.
    if (n.y < -0.5) return 1.0;

    if (n.y > 0.5) {
        // Suelo: baldosa grande y algo de roce.
        float g = min(joint(p.x, 1.6, 0.03, px), joint(p.z, 1.6, 0.03, px));
        float d = mix(0.55, 1.0, g);
        return d * mix(0.94, 1.06, valueNoise(p.xz * 1.1));
    }

    // Pared. Las dos coordenadas de la cara, segun a que eje mira.
    vec2 t = abs(n.x) > 0.5 ? p.zy : p.xy;

    // El zocalo. Treinta centimetros de algo mas oscuro al pie de la pared es
    // la pista mas barata que hay de que esto es una habitacion y no una caja:
    // dice donde esta el suelo aunque no lo veas.
    float d = mix(0.52, 1.0, smoothstep(0.28, 0.32, p.y));

    // Paneles de 1,2 m.
    float g = min(joint(t.x, 1.2, 0.022, px), joint(t.y, 1.2, 0.022, px));
    d *= mix(0.72, 1.0, g);

    // Y manchas grandes: la pintura de un edificio que nadie cuida no es plana.
    // Centradas en 1: un detalle que de media oscurece es un cambio de
    // exposicion disfrazado de textura.
    d *= mix(0.88, 1.12, valueNoise(t * 0.5));
    return d;
}

vec3 trace(vec3 ro, vec3 rd, out float detail) {
    detail = 1.0;
    vec3 radiance = vec3(0.0);
    vec3 throughput = vec3(1.0);
    bool specular = true;   // the camera ray counts as one: it "saw" directly

    // The torch travels with the path, and a mirror reflects it along with the
    // ray. This is what a mirror does to a lamp: it puts a second lamp behind
    // the glass, and what you see *in* the mirror is lit by that one.
    //
    // Without it, aiming the torch at a mirror turned the whole room black, and
    // that was not a bug so much as an honest answer to a question nobody wants
    // asked: a perfect mirror scatters nothing, so with the beam pointed at one
    // there is no directly lit surface anywhere in the room. The light that
    // *should* be there arrives by torch → mirror → wall, and next-event
    // estimation cannot walk a path with a mirror in the middle of it — the
    // reflection is a single direction, and the chance of a random bounce
    // landing on a point-sized lamp is zero.
    vec3 torchPos = uTorchPos;
    vec3 torchDir = uTorchDir;
    bool torchClear = false;
    vec3 cola = vec3(0.0);

    for (int bounce = 0; bounce < ${MAX_BOUNCES}; bounce++) {
        if (float(bounce) >= uBounces) break;

        float t;
        vec3 n, albedo, emissive;
        float material;
        if (!traceScene(ro, rd, t, n, albedo, emissive, material)) {
            radiance += throughput * uSky;
            break;
        }

        vec3 p = ro + rd * t;

        // Solo en el primer choque, y solo en lo que no emite ni refleja: una
        // junta sobre una lampara es una grieta en la lampara, y sobre la
        // sombra que se asoma son azulejos sobre el monstruo.
        if (bounce == 0 && material < 0.5 && dot(emissive, emissive) <= 0.0) {
            // Cuanto mide un pixel SOBRE ESTA SUPERFICIE: el angulo que
            // abarca un pixel por lo lejos que esta, dividido por lo de canto
            // que se vea. Lo segundo no es un adorno — es donde estaban todas
            // las juntas punteadas que quedaban: un suelo visto casi de perfil
            // reparte un pixel por medio metro de baldosa, y con el pixel
            // medido de frente la junta se dibuja mucho mas fina de lo que le
            // toca. El tope de 0,12 evita que al rozar el plano salga infinito.
            float grazing = max(abs(dot(n, rd)), 0.12);
            float px = t * 2.0 * uTanHalfFov / (uResolution.y * grazing);
            detail = surfaceDetail(p, n, px);
        }

        // Emission counts only when the surface was reached by a straight line
        // of sight or a mirror. After a diffuse bounce the lamps were already
        // paid for by next-event estimation, and adding them again would make
        // every room twice as bright as it should be.
        if (specular) radiance += throughput * emissive;

        if (material > 0.5) {
            // A sheen. No mirror is perfect: a little of what lands on one
            // scatters off the glass instead of reflecting, and that little is
            // the whole reason you can see a torch beam land on a mirror at
            // all. Without it the beam crosses the glass leaving no mark, which
            // reads less like a mirror than like a hole.
            radiance += throughput * MIRROR_SHEEN
                * albedo * sampleLights(p, n, torchPos, torchDir, specular);

            // Reflect the torch across this mirror, exactly as the ray is
            // reflected. Distance falls out of it for free: how far the virtual
            // torch is from a surface is how far the light actually travelled,
            // eye to glass to wall.
            torchPos = torchPos - 2.0 * dot(torchPos - p, n) * n;
            torchDir = reflect(torchDir, n);
            // And while nothing but mirrors has happened, the line from here
            // back to the torch *is* the path this ray came down. It was traced
            // a moment ago and nothing was in it, so there is no need to trace
            // it again — and tracing it would get the wrong answer anyway,
            // because it would run into the very mirror it has to pass through.
            torchClear = specular;

            rd = reflect(rd, n);
            ro = p + n * EPS;
            throughput *= albedo * (1.0 - MIRROR_SHEEN);
            specular = true;
            continue;
        }

        specular = false;
        vec3 directa = throughput * albedo * sampleLights(p, n, torchPos, torchDir, torchClear);
        radiance += directa;
        // Si este es el ultimo rebote que se va a dar, lo que siga no se traza
        // y hay que estimarlo. Si no, se traza de verdad y no hay nada que
        // estimar — ni siquiera si la ruleta rusa mata el camino aqui, porque
        // la ruleta ya es insesgada: lo que mata lo compensa escalando a los
        // que sobreviven, y sumarle ademas una cola seria contarlo dos veces.
        cola = (float(bounce) + 1.0 >= uBounces)
            ? directa * uTail + throughput * albedo * uTailAmbient
            : vec3(0.0);
        // Only the first surface after the mirrors gets that for free. Past it
        // the path has scattered, and where it goes next has nothing to do with
        // where it came from.
        torchClear = false;

        // La direccion del primer rebote: repartida. Es la que mas ruido
        // pone de largo —de ella sale toda la luz indirecta— y es la unica que
        // todos los caminos piden, en la misma dimension y en el mismo orden.
        // Los rebotes de despues no: cuando se llega a ellos cada camino ha
        // pedido un numero distinto de numeros, asi que no hay dimension fija
        // que repartir, y ademas traen mucha menos energia.
        rd = bounce == 0
            ? cosineHemisphere(n, spread(2.0, uJitter.z), spread(3.0, uJitter.w))
            : cosineHemisphere(n, rand(), rand());
        ro = p + n * EPS;
        throughput *= albedo;      // the cosine and the pdf cancelled

        // Ruleta rusa. Hasta aqui todos los caminos vivian los mismos rebotes,
        // y eso reparte el trabajo al reves de como aporta: un rayo que ya
        // perdio el noventa por ciento de lo que traia en tres paredes oscuras
        // cuesta un rebote entero igual que el primero y suma casi nada.
        //
        // La regla es matarlos al azar con probabilidad 1 - q y multiplicar por
        // 1/q a los que sobreviven. No es una aproximacion: la esperanza no
        // cambia (q * x/q + (1-q) * 0 = x), asi que la imagen a la que esto
        // converge es exactamente la misma. Lo que cambia es que el camino
        // medio se acorta, y lo que se ahorra se gasta en mas muestras.
        //
        // Dos detalles sin los cuales esto hace mas mal que bien. Los primeros
        // rebotes no entran: son los que mas pesan y los que menos ruido
        // toleran. Y q va acotado: con q libre, un camino casi muerto que
        // sobrevive se multiplica por un numero enorme y deja una mota blanca
        // que no se va con ninguna cantidad de muestras.
        if (uRoulette > 0.5 && bounce >= ${RR_FIRST_BOUNCE}) {
            float q = clamp(max(throughput.r, max(throughput.g, throughput.b)),
                ${RR_MIN_SURVIVAL}, ${RR_MAX_SURVIVAL});
            if (rand() > q) break;
            throughput /= q;
        }
    }
    // Y la luz que se quedo sin rebotar, estimada. Vale cero si el camino se
    // acabo por escaparse o por la ruleta antes del limite: ahi no se trunco
    // nada, se tiene la respuesta de verdad.
    return radiance + cola;
}

vec3 debugView(vec3 ro, vec3 rd) {
    float t;
    vec3 n, albedo, emissive;
    float material;
    if (!traceScene(ro, rd, t, n, albedo, emissive, material)) return vec3(0.0, 0.0, 0.15);
    if (uDebug < 1.5) return n * 0.5 + 0.5;
    if (uDebug < 2.5) return albedo + emissive * 0.1;
    if (uDebug < 3.5) return vec3(fract(t * 0.2), clamp(t / 25.0, 0.0, 1.0), 0.0);
    vec3 p = ro + rd * t;
    return albedo * sampleLights(p, n, uTorchPos, uTorchDir, false);
}

void main() {
    gWhite = 0.0;
    gPixel = gl_FragCoord.xy;
    gTests = 0.0;

    // The guide buffer the denoiser filters along: the first hit's normal, and
    // how far away it is. One primary ray — no bounces, no shadow rays, no
    // randomness — so it costs a fraction of a traced frame. And it depends
    // only on where the camera is, so while the camera is still it does not
    // change and is not redrawn at all.
    //
    // Alpha below zero means the ray left the building, which is how the filter
    // knows not to drag the sky across a wall.
    if (uDebug > 6.5) {
        vec2 gndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
        vec3 grd = normalize(uCamForward
            + uCamRight * (gndc.x * uTanHalfFov * uAspect)
            + uCamUp * (gndc.y * uTanHalfFov));
        float gt;
        vec3 gn, galbedo, gemissive;
        float gmaterial;
        if (traceScene(uCamPos, grd, gt, gn, galbedo, gemissive, gmaterial)) {
            gl_FragColor = vec4(gn, gt);
        } else {
            gl_FragColor = vec4(0.0, 0.0, 0.0, -1.0);
        }
        return;
    }

    // Only the views that answer a question about a *single* hit return here.
    // Modes 5 and 6 are about the whole path, so they have to wait until it has
    // been traced — catching them in this block was a bug of mine that made the
    // cost view report the cost of one ray and the unaccumulated view report
    // direct light, both of which looked plausible and neither of which was
    // what the label said.
    if (uDebug > 0.5 && uDebug < 4.5) {
        vec2 dndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
        vec3 drd = normalize(uCamForward
            + uCamRight * (dndc.x * uTanHalfFov * uAspect)
            + uCamUp * (dndc.y * uTanHalfFov));
        gl_FragColor = vec4(debugView(uCamPos, drd), 1.0);
        return;
    }

    // Jittered inside the pixel, so the same averaging that removes the noise
    // also antialiases the edges. A ray tracer gets that for nothing; a
    // rasteriser needs a whole multisampling scheme for it.
    // El punto dentro del pixel: repartido. Es antialiasing, y con ruido
    // blanco un borde tarda cientos de muestras en dejar de temblar.
    vec2 jitter = vec2(spread(0.0, uJitter.x), spread(1.0, uJitter.y)) - 0.5;
    vec2 ndc = ((gl_FragCoord.xy + jitter) / uResolution) * 2.0 - 1.0;

    vec3 rd = normalize(uCamForward
        + uCamRight * (ndc.x * uTanHalfFov * uAspect)
        + uCamUp * (ndc.y * uTanHalfFov));

    float detail;
    vec3 colour = trace(uCamPos, rd, detail);


    // Mode 6: what the pixel cost, as box tests over the whole path — primary
    // ray, bounces and shadow rays. Scaled so that white is 256 tests, which
    // also makes the number readable back out of the buffer by multiplying.
    // This is the one measurement of the grid that does not depend on what
    // hardware it ran on.
    if (uDebug > 5.5) {
        float cost = gTests / 256.0;
        gl_FragColor = vec4(cost, cost, cost, 1.0);
        return;
    }

    // Mode 5: the full path, but written straight out without averaging. It is
    // the one thing that separates "the tracer is wrong" from "the accumulation
    // is wrong", and those two look identical on screen.
    if (uDebug > 4.5) {
        gl_FragColor = vec4(colour, detail);
        return;
    }

    // Averaged with everything traced before it. Linear light, no tone mapping
    // yet: squashing the range before averaging would bias the result towards
    // whatever the bright samples happened to be.
    vec3 previous = texture2D(uHistory, vUv).rgb;
    // El detalle no se promedia: es el mismo en cada muestra del mismo pixel
    // —la camara no se movio, si se hubiera movido esto se habria reiniciado—
    // y promediarlo solo le sumaria aritmetica a un numero que no cambia.
    gl_FragColor = vec4(mix(previous, colour, uBlend), detail);
}
`;

// The second pass: the accumulation buffer is linear radiance with no ceiling,
// and a monitor is neither. Exposure, a filmic curve and gamma, once, here —
// doing it inside the tracer would mean tone mapping each sample separately and
// averaging the results, which is not the same thing and looks washed out.
export const PRESENT_FRAGMENT = `
precision highp float;

varying vec2 vUv;
uniform sampler2D uImage;
uniform float uExposure;

// Las chispas de una rafaga se dibujan aqui, despues de acumular y despues de
// filtrar, y no dentro del trazador donde nacen. El motivo es que el filtro que
// quita el ruido se guia por normales y profundidad: delante de una pared lisa
// todos los pixeles son el mismo pixel para el, asi que repartia el nucleo de
// la chispa por la pared entera y lo que quedaba era una mancha. Y repartirlo
// no era un fallo del filtro sino su trabajo.
//
// El halo no tiene ruido que quitar: es una formula cerrada, no una muestra.
// Lo que no tiene ruido no pasa por el quitarruidos.
uniform sampler2D uGuide;      // normal en xyz, distancia del primer choque en a
${CAMERA_UNIFORMS}
uniform vec3  uSparkPos[${MAX_LIGHTS}];
uniform vec3  uSparkColor[${MAX_LIGHTS}];
uniform int   uSparkCount;

// El halo de una chispa, visto de frente. No es transporte de luz: es lo que se
// ve de una fuente puntual mirandola, que si no fuera por esto seria nada.
// Solo para el rayo primario, y solo hasta donde ese rayo choca, para que una
// chispa detras de una pared no se vea a traves de ella.
vec3 sparkGlow(vec3 ro, vec3 rd, float maxT) {
    vec3 glow = vec3(0.0);
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
        if (i >= uSparkCount) break;
        vec3 centre = uSparkPos[i];
        vec3 toward = centre - ro;
        float along = dot(toward, rd);
        if (along <= 0.0 || along > maxT) continue;
        // Distancia del centro a la recta del rayo, al cuadrado, por Pitagoras:
        // la hipotenusa es toward y el cateto que va sobre el rayo es along.
        float perp2 = max(0.0, dot(toward, toward) - along * along);
        // Un nucleo apretado y un halo suave alrededor. Con una sola curva
        // hay que elegir entre una chispa del tamano de un pixel o una mancha
        // de medio metro; con dos, el nucleo mide centimetros y el halo se
        // apaga a un palmo. perp2 esta en metros, asi que una chispa lejana se
        // encoge sola, que es lo que hace un punto de luz.
        // La escala separa lo que la chispa ALUMBRA de lo que la chispa SE VE.
        // Lo primero es fisica y sale de su potencia; lo segundo es cuanto
        // ocupa en la imagen una fuente que, siendo un punto, no ocuparia
        // nada. Atadas con el mismo numero, subir una quema la otra.
        glow += uSparkColor[i] * 0.055
            * (1.0 / (1.0 + perp2 * 2000.0) + 0.25 / (1.0 + perp2 * 60.0));
    }
    return glow;
}



// Narkowicz's fit of the ACES filmic curve: cheap, and it rolls the highlights
// off instead of clipping a bright lamp to a white rectangle.
vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
    vec4 img = texture2D(uImage, vUv);
    // El alfa trae el detalle de la superficie del primer choque: juntas,
    // zocalo, manchas. Llega hasta aqui sin pasar por el filtro, asi que esta
    // nitido aunque el resto de la imagen venga suavizada.
    //
    // Se multiplica aqui y no dentro del trazador: ahi dentro oscureceria
    // tambien la luz que rebota de esta pared a la de al lado, que es una
    // diferencia que no se ve, a cambio de un detalle que el filtro si borra.
    vec3 colour = img.rgb * img.a * uExposure;

    if (uSparkCount > 0) {
        vec2 ndc = vUv * 2.0 - 1.0;
        vec3 rd = normalize(uCamForward
            + uCamRight * (ndc.x * uTanHalfFov * uAspect)
            + uCamUp * (ndc.y * uTanHalfFov));
        // La distancia del primer choque la tiene la guia del quitarruidos,
        // que ya esta dibujada y no cambia mientras la geometria no se mueva.
        // Sin ella una chispa detras de una pared se veria a traves de ella.
        float depth = texture2D(uGuide, vUv).a;
        colour += sparkGlow(uCamPos, rd, depth < 0.0 ? 1.0e6 : depth) * uExposure;
    }

    colour = aces(colour);
    gl_FragColor = vec4(pow(colour, vec3(1.0 / 2.2)), 1.0);
}
`;
