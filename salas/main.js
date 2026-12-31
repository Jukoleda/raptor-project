// Las Salas — a building you can walk through, lit by tracing light.
//
// The whole image comes out of one fragment shader. The engine's renderer is
// not used at all here: there is nothing in the entity list but a single object
// whose `draw` runs two full-screen passes, which is also the shortest possible
// demonstration that `App` is a shell and not a renderer — a scene can replace
// how it draws entirely and keep the canvas, the loop, the input and the rest.
//
// How a frame goes:
//
//   1. The player walks and looks; collision is against the same boxes the
//      shader traces, so what stops you is what you can see.
//   2. The tracer pass fires a jittered ray per pixel, follows it through up to
//      N bounces, and writes the result averaged into a float buffer — mixed
//      with the frame before it, which is what turns one noisy sample per pixel
//      into a clean picture over about a second of standing still.
//   3. The present pass tone maps that buffer onto the canvas.
//
// Two buffers ping-pong because a shader cannot read the texture it is writing
// to. Standing still, the blend is 1/n and the image is a true running average.
// Moving, it is held at a floor: the result is a touch of ghosting instead of a
// full reset to raw noise every frame, and ghosting is far easier to look at.

import App from "../components/app.js";
import { el, kv, slider, select, button, hint } from "../components/ui/index.js";
import RenderTarget from "../components/render/renderTarget.js";
import ScreenPass, { dataTexture } from "../components/render/screenPass.js";
import FirstPerson from "../components/controls/firstPerson.js";
import { clamp } from "../components/math/angles.js";
import {
    buildWindow, spawnPoint, cellAt, nearestLights, packScene, MATERIAL, LIT_ROOMS,
    makeFlare, castRay, MAX_FLARES,
    SWITCH_REACH,
} from "./world.js";
import { buildGrid, GRID_CELLS } from "./grid.js";
import {
    traceFragment, PRESENT_FRAGMENT, MAX_LIGHTS, MOVING_LIGHT_SAMPLES, STILL_LIGHT_SAMPLES, FIGURE_BOXES,
} from "./tracer.js";
import { ATROUS_FRAGMENT, ATROUS_PASSES } from "./denoise.js";
import { createAutoScale } from "./autoScale.js";
import { createPhotons, MAX_PHOTONS } from "./photons.js";
import { createShades } from "./shades.js";
import { createSounds } from "./sounds.js";

const STYLES = `
    html, body { height: 100%; overflow: hidden; }
    #app { height: 100vh; padding: 0; gap: 0; align-items: stretch; flex-wrap: nowrap; }
    #stage { flex: 1; width: 100%; height: 100%; border-radius: 0; box-shadow: none; background: #05070c; }
    /* The framework's own rule is \`#stage canvas { height: auto }\`, an id plus
       an element, so a bare \`canvas\` selector loses to it however late it is
       injected and the canvas stays a 4:3 letterbox. */
    #stage canvas { width: 100%; height: 100%; max-width: none; cursor: crosshair; }

    .hud {
        position: absolute; top: 12px; left: 12px; z-index: 2;
        display: flex; gap: 8px; pointer-events: none; font-variant-numeric: tabular-nums;
    }
    .hud .chip {
        padding: 6px 11px; border-radius: 9px; background: rgba(6, 10, 20, .66);
        border: 1px solid rgba(255, 255, 255, .13); font-weight: 700; font-size: 15px; color: #e9edf7;
    }
    .hud .chip small { display: block; font-size: 9.5px; font-weight: 500; color: #8e9ab4; letter-spacing: .06em; }

    .tools { position: absolute; top: 12px; right: 12px; z-index: 4; display: flex; gap: 8px; }
    .tools button {
        width: 38px; height: 38px; padding: 0; border-radius: 10px; font-size: 16px;
        background: rgba(6, 10, 20, .66); border: 1px solid rgba(255, 255, 255, .16);
        color: #e9edf7; cursor: pointer;
    }
    .tools button:hover { background: rgba(38, 50, 78, .85); }

    .settings {
        position: absolute; top: 60px; right: 12px; z-index: 4; width: 300px; display: none;
        max-height: calc(100% - 72px); overflow-y: auto;
        background: rgba(10, 14, 24, .92); border: 1px solid rgba(255, 255, 255, .14);
        border-radius: 12px; padding: 14px; backdrop-filter: blur(3px);
    }
    .settings.show { display: block; }
    .settings h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .09em; color: #8e9ab4; margin: 0 0 10px; }
    /* La tercera columna es el valor impreso, y hay valores que son palabras
       —"mientras apretás", "sin tope", "auto · 360p"— no números de tres
       cifras. Con 34 px cabía "100" y se salía todo lo demás por el borde
       derecho de la pantalla, sin que nada lo indicara. */
    .settings .row { display: grid; grid-template-columns: 1fr 84px 78px; align-items: center; gap: 8px; margin: 9px 0; }
    .settings .row label { font-size: 12.5px; color: #c3cbdd; }
    .settings .row input[type=range] { width: 100%; }
    .settings .row .val { font-size: 11.5px; color: #8e9ab4; text-align: right; line-height: 1.25; overflow-wrap: anywhere; }
    .settings .row select { grid-column: 2 / 4; width: 100%; background: #1b2234; color: #e9edf7;
        border: 1px solid #38405a; border-radius: 6px; padding: 4px 6px; font-size: 12px; }
    .settings .kv { display: flex; justify-content: space-between; font-size: 12.5px; margin: 5px 0; }
    .settings .kv .k { color: #8e9ab4; }
    .settings button { width: 100%; padding: 8px; font-size: 13px; border-radius: 8px; margin-top: 8px;
        background: #243151; border: 1px solid #3c527f; color: #e9edf7; cursor: pointer; }
    .settings button:hover { background: #2e3f68; }
    .settings .hint { font-size: 11.5px; color: #78839b; margin-top: 10px; line-height: 1.5; text-align: left; }

    .curtain {
        position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column;
        align-items: center; justify-content: center; gap: 8px; text-align: center; padding: 24px;
        background: radial-gradient(120% 90% at 50% 40%, rgba(16, 22, 44, .28) 0%, rgba(4, 6, 12, .86) 72%);
        pointer-events: none;
    }
    .curtain.hide { display: none; }
    .curtain h1 { font-size: clamp(30px, 6vw, 52px); margin: 0; font-weight: 800; color: #eaf0ff;
        letter-spacing: -.02em; text-shadow: 0 4px 0 rgba(0,0,0,.5); }
    .curtain .sub { color: #9aa6c0; font-size: 14px; max-width: 42ch; line-height: 1.6; margin: 6px 0 16px; }
    .curtain .go { font-size: 15px; font-weight: 700; color: #8ab6f0; }
    .curtain .keys { margin-top: 16px; font-size: 12px; color: #78839b; line-height: 2; }
    /* A phone has no pointer to lock and no keyboard to press. */
    /* Los botones van encima del stick de mirar, no al lado: el stick ocupa
       124 px desde 20 px del borde, y un pad en la esquina le cae justo
       encima. */
    #stage .pad.right { bottom: 162px; }
    .curtain .touch { display: none; }
    @media (pointer: coarse) {
        .curtain .keys .mouse { display: none; }
        .curtain .touch { display: block; }
        .curtain .go { display: none; }
    }
    /* El aviso de interacción. Bajo el centro y no encima: ahí es donde se
       mira cuando te acercás a una pared, y no tapa lo que estás alumbrando. */
    .hint { position: absolute; left: 50%; bottom: 17%; transform: translateX(-50%);
        display: none; align-items: center; gap: 8px; padding: 8px 14px;
        border-radius: 999px; background: rgba(12,16,24,.72);
        border: 1px solid rgba(255,255,255,.16); color: #e8eefc;
        font: 500 15px/1 system-ui, sans-serif; letter-spacing: .01em;
        pointer-events: none; z-index: 4; }
    .hint.show { display: flex; }
    .hint b { display: inline-block; min-width: 20px; padding: 3px 6px; border-radius: 5px;
        background: rgba(255,255,255,.16); font-weight: 700; text-align: center; }
    /* Con el dedo no hay tecla que apretar: el aviso es el botón. */
    @media (pointer: coarse) {
        .hint b { display: none; }
        .hint.show { pointer-events: auto; padding: 12px 20px; }
    }

    .over { position: absolute; inset: 0; display: none; flex-direction: column; gap: 10px;
        align-items: center; justify-content: center; text-align: center; z-index: 7;
        background: rgba(6, 5, 7, .88); backdrop-filter: blur(3px); }
    .over.show { display: flex; }
    .over h2 { margin: 0; font-size: clamp(24px, 5vw, 40px); font-weight: 800; color: #e9c8c0;
        letter-spacing: -.02em; }
    .over .line { color: #9aa6c0; font-size: 14px; line-height: 1.7; }
    .over .again { margin-top: 10px; font-size: 14px; font-weight: 700; color: #8ab6f0; }
    .curtain kbd { background: #1b2234; border: 1px solid #38405a; border-bottom-width: 2px;
        border-radius: 4px; padding: 1px 6px; font-family: inherit; font-size: 11px; color: #cfd8f0; }
`;

const CAMERA_FOV = 70;   // grados, vertical

// --- How much history a moving frame may reuse ----------------------------
//
// The first version held this at a constant third while the camera moved at
// all, and that was wrong in a way you only see by playing: turning on the spot
// smeared the whole picture, while walking looked fine. The reason is that the
// two move the image by wildly different amounts. Walking a step shifts a wall
// four metres away by a degree or two; a flick of the mouse swings the view
// thirty. Averaging three frames is invisible in the first case and is a smear
// in the second, because the three frames have nothing in common.
//
// So the blend follows how far the *image* moved, not whether the player did.
// `SNAP` is the share of the screen past which the previous frame is worth
// nothing and is dropped outright.
const REFERENCE_DEPTH = 4.0;   // metros: una pared de habitación
const SNAP = 0.055;            // ~5,5 % de la pantalla en un fotograma
const MIN_BLEND = 0.15;        // lo más que se conserva cuando casi nada cambió

// Degrees per second at full stick deflection. Fast enough to turn round
// without a second swipe, slow enough to aim.
const LOOK_SPEED = 130;

// Shortest signed gap between two angles in degrees, so crossing ±180 is not a
// 360-degree jump that reads as a teleport.
function angleGap(a, b) {
    return ((((a - b + 180) % 360) + 360) % 360) - 180;
}
// Below this the image is mush; above it, a laptop GPU starts to crawl. The
// slider lives between them.
// Alturas de trazado, en píxeles de verdad. Un porcentaje del lienzo era una
// trampa: el mismo "50 %" son 84 mil píxeles en una ventana chica y 1,44
// millones en una pantalla retina a pantalla completa, porque el búfer del
// dispositivo ya viene multiplicado por la densidad. Diecisiete veces más
// trabajo con el mismo número en la pantalla. Lo que cuesta un trazador se
// mide en píxeles trazados, no en porcentajes de algo que cambia de tamaño.
const TRACE_HEIGHTS = [144, 200, 288, 360, 480, 600, 720, 900];
// Objetivo de fotogramas por segundo del modo automático, con una banda muerta
// ancha: subir y bajar tienen que estar bien separados o la resolución oscila
// entre dos valores para siempre, que se ve peor que quedarse en el malo.
// Apuntar a fluido, no a jugable: en un teléfono a 60 Hz quedarse en 36 se
// nota en cada giro de cabeza, y nadie mira una pared con lupa mientras corre.
const AUTO_FLOOR = 45;
const AUTO_CEILING = 56;
// Rápido para bajar, lento para volver a subir. Bajar protege la fluidez, que
// es lo que se nota; subir la arriesga a cambio de un detalle que, sobre una
// imagen que ya viene ampliada, casi no se ve.
const AUTO_DROP_PATIENCE = 1.2;
const AUTO_CLIMB_PATIENCE = 5;
// Rebotes como mucho mientras la cámara se mueve.
// Los dos irracionales de la secuencia R2: el equivalente en dos dimensiones
// de la razón áurea. Avanzar por ellos reparte las muestras de un píxel por el
// cuadrado unidad mucho mejor que el azar, y a cualquier número de muestras,
// no sólo a potencias de dos.
// Cuatro irracionales, uno por dimensión repartida: dos para el punto dentro
// del píxel y dos para la dirección del primer rebote. Tienen que ser DISTINTOS
// entre sí — con el mismo en dos dimensiones, esas dos avanzan igual cada
// fotograma y quedan emparejadas para siempre, que no se ve como ruido sino
// como que la imagen converge a otro brillo. Los dos primeros son la secuencia
// R2 (la razón áurea en dos dimensiones); los otros dos, la de tres menos su
// tercer término.
const SPREAD_ALPHAS = [
    0.7548776662466927, 0.5698402909980532,
    0.8191725133961644, 0.3379748378589020,
];

// Cuánto vale la luz que no se traza, como fracción de la recogida en el
// último vértice. Sale de medir: con la cola en 0, los rebotes capturan el
// 75,3 %, 89,1 %, 96,2 % y 98,5 % de la luz de la sala. Lo que falta es una
// serie geométrica de razón ~0,4, y su suma es lo que esto repone.
// La cola: lo que se repone de la luz que no se traza, y que sale de medir.
// Con la cola en cero, los rebotes capturan el 75,3 %, 89,1 %, 96,2 % y 98,5 %
// de la luz de la sala; lo que falta es una serie geométrica de razón ~0,4.
//
// Van las dos partes porque reponen cosas distintas. La proporcional sigue a
// la luz directa del último vértice y es la que recoge lo que rebota de la
// linterna. La de fondo llega igual a todas las caras, incluidas las que no
// ven ninguna lámpara — que es justo donde la proporcional multiplica por cero
// y donde el error se concentra. Medido a dos rebotes: sin cola 0,070 de
// diferencia con la referencia; sólo proporcional, 0,051; las dos, 0,047.
const TAIL_GAIN = 0.12;
// Lo que vale un vatio-metro-cuadrado de lámpara como fondo. Calibrado para
// que la planta entera encendida dé los 0,10 que midió el barrido.
const TAIL_AMBIENT_K = 8.0e-5;
let tailGain = TAIL_GAIN;
let tailAmbient = 0;
// Lo que el deslizador deja pasar de la cola, de 0 a 1.
let tailScale = 1;

// Mientras te movés baja la RESOLUCIÓN, no los rebotes.
//
// Durante mucho tiempo fue al revés: dos rebotes en movimiento y tres quieto.
// Suena razonable —la imagen se va a tirar igual al fotograma siguiente— y es
// el peor cambio de los dos. Medido a la misma fluidez, contra una referencia
// convergida de cuatro rebotes a 600p:
//
//     1 rebote  a 480p → 0,0889 de error
//     2 rebotes a 360p → 0,0415
//     3 rebotes a 288p → 0,0160
//     4 rebotes a 288p → 0,0135
//
// Tres rebotes a menos resolución está 2,6 veces más cerca de la verdad que
// dos a más resolución, pagando lo mismo. Y el orden no cambia con el tiempo:
// sale igual con cinco muestras que con noventa.
//
// La razón es que los dos errores son de distinta especie. Lo que falta por
// cortar los rebotes es SESGO: luz que nunca llega, no se va con más muestras
// y deja negro lo que debería estar iluminado. Lo que falta por bajar la
// resolución es DETALLE, y el ojo lo perdona — sobre todo en movimiento, que
// es justo cuando se baja.
const MOVING_DROP = 2;          // escalones de resolución mientras te movés
// Y lo que hay que llevar quieto para recuperarla. Sin esto, caminar a
// pasitos reasignaría los búferes varias veces por segundo.
const STILL_BEFORE_SHARP = 0.3;
// Sobre cuántos fotogramas se promedia mientras vuelan chispas: es a la vez
// menos ruido y la estela que deja una. Corto y parpadea, largo y se arrastra.
const SPARK_TRAIL = 7;

App.boot({ title: "Las Salas", styles: STYLES, panel: false }, (app) => {
    const gl = app.gl;
    const canvas = app.canvas;
    // Con la resolución de trazado fijada en píxeles de verdad, el búfer del
    // lienzo ya no multiplica el coste: solo decide lo fino que es el último
    // blit. 2 en una pantalla densa son cuatro veces más píxeles que presentar
    // por una mejora que, sobre una imagen que ya viene ampliada desde 360p,
    // no se ve.
    app.watchResize({ maxPixelRatio: 1.5 });

    // --- The building -----------------------------------------------------
    // --- The endless building ---------------------------------------------
    //
    // There is no level. There is a function from a place to what is there, and
    // what the renderer holds is a *window* of cells around the player, rebuilt
    // when the player crosses into a new cell. Walk far enough in any direction
    // and the building keeps coming; walk back and it is the building you left,
    // because nothing about it was ever stored — it was derived, and deriving it
    // again gives the same answer.
    const WORLD_SEED = 20261229;
    // Hasta dónde llega el ruido de sus pasos. Más lejos que eso no es que se
    // oiga flojo: es que no se oye, y el silencio tiene que significar algo.
    // Hasta dónde se oye el roce de una que aparece. Más lejos que esto no es
    // que suene flojo: es que no suena, y el silencio tiene que significar algo.
    // Hasta dónde se oye el canto de una sombra, y cuánto suena. Más lejos que
    // el roce: el roce es un aviso de una vez, el canto es lo que te dice que
    // sigue ahí.
    // El edificio está a oscuras y la luz la llevás vos. Las lámparas del techo
    // siguen existiendo en el plano —`room.lit` dice cuáles— pero no se
    // construyen, así que encenderlas es volver a armar la ventana.
    let lamps = false;
    // Las salas cuya llave ya pulsaste. Es lo único de este edificio que no
    // sale del hash: todo lo demás se deduce de dónde estás, y esto de lo que
    // hiciste. Por eso vive aquí y no en el generador, y por eso sobrevive a
    // que la ventana se reconstruya debajo tuyo.
    const litRooms = new Set();
    const GOAL = 6;
    let won = false;
    let torchOn = true;
    let torchPower = 14;
    // La linterna es un fogonazo: dura lo que la tengas apretada. Soltás y
    // vuelve la oscuridad, y lo que la sala tenía encima se lo lleva con ella.
    // Quieto y apretando, la imagen converge: es una exposición larga, revelás
    // la sala aguantando. Con `torchHold` en false vuelve a estar siempre dada.
    let torchHold = true;
    let flashing = false;    // ...y ahora mismo, ¿la están apretando?
    let mouseFlash = false;  // el botón izquierdo, que no pasa por el teclado
    // Las bengalas que hay sembradas por el mundo, en coordenadas del mundo.
    // No son del plano, así que no salen del hash: viven aquí y se vuelven a
    // meter en cada ventana que se arma.
    let flares = [];
    // La ráfaga: un puñado de chispas que salen del ojo, rebotan en lo que
    // encuentran y se apagan. Van como luces y no como geometría porque una
    // luz son tres uniformes que se escriben gratis cada fotograma, y meterlas
    // en la escena obligaría a rehacer textura, rejilla y empaquetado en cada
    // uno: 4,5 ms en un teléfono, un cuarto del presupuesto, para mover ocho
    // cajitas.
    const photons = createPhotons();
    let sparkCount = 0;
    // El modo de juego. «Solo» es el edificio y nada más. «Con sombras» añade
    // las presencias: se asoman por los bordes, se van si las alumbrás o si te
    // acercás, y nunca te tocan. No hay forma de perder a propósito — lo que
    // tensa el edificio no es el riesgo, es no poder comprobar lo que viste.

    // Las presencias. No persiguen y no alcanzan: se asoman por los bordes y
    // se van si las alumbrás o si te acercás. Por eso ya no hay forma de
    // perder — la tensión no es el riesgo, es no saber si lo que viste estaba.
    let presences = true;
    const shades = createShades({ random: Math.random });
    const sounds = createSounds(app.audio);
    let elapsed = 0;
    const figMin = new Float32Array(FIGURE_BOXES * 3);
    const figMax = new Float32Array(FIGURE_BOXES * 3);
    const figAlbedo = new Float32Array(FIGURE_BOXES * 3);
    const figEmissive = new Float32Array(FIGURE_BOXES * 3);
    let figCount = 0;

    let roulette = true;
    let glowOn = true;
    // Cuántas veces se le ha preguntado al automático. Es lo que hace
    // comprobable la regla de que una ráfaga no le llega: lo que se mira es
    // si se le pregunta, no si cambia de opinión.
    let autoSteps = 0;
    // El halo de las chispas se dibuja en el pase de presentación, después del
    // quitarruidos, así que necesita sus centros y sus colores por su cuenta.
    const sparkPos = new Float32Array(MAX_LIGHTS * 3);
    const sparkColor = new Float32Array(MAX_LIGHTS * 3);
    const TORCH_TINT = [1.0, 0.93, 0.78];
    const TORCH_INNER = 16;     // grados: el centro del haz
    const TORCH_OUTER = 27;     // grados: donde se apaga del todo
    const TORCH_RADIUS = 0.06;  // el tamaño de la bombilla, que da la penumbra
    const WINDOW_RADIUS = 3;      // celdas a cada lado: 7×7 ≈ 45 m de lado

    let world = null;
    let windowCell = null;
    let packed = null;
    let sceneTexture = null;

    // The acceleration grid: a plan of the building chopped into cells, so a
    // ray tests the few boxes in the cells it actually crosses instead of all
    // of them. Two textures: the per-cell (start, count) and the flat list of
    // box indices they point into.
    let grid = null;
    let gridCells = GRID_CELLS;
    let cellTexture = null;
    let indexTexture = null;
    let rebuildMs = 0;

    // Everything the GPU holds about the world, remade for a new window centre.
    // This runs when the player crosses a cell boundary — every few seconds of
    // walking — so it has to be quick but not free.
    function rebuildWorld(cell) {
        const started = performance.now();
        world = buildWindow({
            seed: WORLD_SEED,
            centre: cell,
            radius: WINDOW_RADIUS,
            // El ajuste «lámparas del techo» sigue mandando sobre todo: es el
            // modo de mirar el edificio. Con él apagado, manda lo que pulsaste.
            lamps: lamps ? true : (id) => litRooms.has(id),
            extra: flares,
        });
        packed = packScene(world.boxes);
        grid = buildGrid(world.boxes, { cells: gridCells });

        for (const texture of [sceneTexture, cellTexture, indexTexture]) {
            if (texture) gl.deleteTexture(texture);
        }
        sceneTexture = dataTexture(gl, { ...packed, precision: "float" });
        cellTexture = dataTexture(gl, {
            width: grid.cellWidth, height: grid.cellHeight, data: grid.cellData, precision: "float",
        });
        indexTexture = dataTexture(gl, {
            width: grid.indexWidth, height: grid.indexHeight, data: grid.indexData, precision: "float",
        });

        windowCell = cell;
        rebuildMs = performance.now() - started;
        pickLights();
        resetAccumulation();
        return world;
    }

    // Every lamp in the window is geometry and can be looked at; only the
    // nearest few are *sampled* for direct light, because each one costs a
    // shadow ray per bounce per pixel. Which few depends on where the player
    // is, not on where the window happens to be centred, so it is chosen here
    // rather than when the window is built.
    const lightMin = new Float32Array(MAX_LIGHTS * 3);
    const lightMax = new Float32Array(MAX_LIGHTS * 3);
    const lightColor = new Float32Array(MAX_LIGHTS * 3);
    let litCount = 0;

    // Dónde están tus ojos. De aquí sale todo: la cámara, el haz de la
    // linterna, el origen de una bengala y los oídos. Estaba escrito a mano en
    // cinco sitios, que es cinco sitios donde `eyeHeight` puede quedar fuera.
    function eyePoint() {
        return {
            x: player.position.x,
            y: player.position.y + player.eyeHeight,
            z: player.position.z,
        };
    }

    // Arrancar no es colocar nada: cada sombra elige su borde cuando le
    // toca salir, y para eso necesita saber dónde estás. Lo único que hay que
    // hacer aquí es olvidar la partida anterior.
    // Volver a empezar las sombras, y nada más. Lo usa el selector de modo:
    // cambiar de «Solo» a «Con sombras» no tiene por qué borrarte la partida.
    function startShades() {
        sounds.stopChirps();
        shades.forget();
        packFigures();
        resetAccumulation();
    }

    // Partida nueva. Esto es lo que hace el clic en el cartel del final, y lo
    // que faltaba: antes reiniciaba las sombras y nada más, así que la partida
    // siguiente arrancaba con `won` puesto y las seis salas encendidas. Pulsar
    // una llave devolvía false, la `E` caía al else y tiraba una bengala, y lo
    // que se veía desde dentro era «no puedo tocar los interruptores» — que no
    // tenía nada que ver con los interruptores.
    function restartGame() {
        startShades();
        litRooms.clear();
        won = false;
        elapsed = 0;
        lamps = false;
        flares.length = 0;
        photons.clear();
        rebuildWorld(windowCell);
        pickLights();
        refreshHud();
        resetAccumulation();
    }

    function packFigures() {
        const cajas = presences ? shades.boxes() : [];
        figCount = Math.min(cajas.length, FIGURE_BOXES);
        figMin.fill(0);
        figMax.fill(0);
        figAlbedo.fill(0);
        figEmissive.fill(0);
        for (let i = 0; i < figCount; i++) {
            const b = cajas[i];
            figMin[i * 3] = b.min.x; figMin[i * 3 + 1] = b.min.y; figMin[i * 3 + 2] = b.min.z;
            figMax[i * 3] = b.max.x; figMax[i * 3 + 1] = b.max.y; figMax[i * 3 + 2] = b.max.z;
            figAlbedo.set(b.albedo, i * 3);
            figEmissive.set(b.emissive, i * 3);
        }
    }

    function pickLights() {
        // Las chispas primero y sin pasar por el sorteo de cercanía. Son pocas,
        // duran un instante y son lo único de la escena que se mueve: son justo
        // las que no pueden quedarse fuera del reparto. Y van las primeras
        // porque el shader distingue cuáles llevan halo por el índice.
        const sparks = photons.lights();
        sparkCount = Math.min(sparks.length, MAX_LIGHTS);
        const sitio = MAX_LIGHTS - sparkCount;
        const near = sitio > 0
            ? nearestLights(world.lights, player ? player.position : world.middle,
                Math.min(sitio, LIT_ROOMS))
            : [];
        const todas = [...sparks.slice(0, sparkCount), ...near];
        lightMin.fill(0);
        lightMax.fill(0);
        lightColor.fill(0);
        sparkPos.fill(0);
        sparkColor.fill(0);
        sparks.slice(0, sparkCount).forEach((spark, i) => {
            sparkPos[i * 3] = (spark.min.x + spark.max.x) / 2;
            sparkPos[i * 3 + 1] = (spark.min.y + spark.max.y) / 2;
            sparkPos[i * 3 + 2] = (spark.min.z + spark.max.z) / 2;
            sparkColor.set(spark.emissive, i * 3);
        });
        todas.forEach((light, i) => {
            lightMin.set([light.min.x, light.min.y, light.min.z], i * 3);
            lightMax.set([light.max.x, light.max.y, light.max.z], i * 3);
            lightColor.set(light.emissive, i * 3);
        });
        litCount = todas.length;

        // Y la irradiancia de fondo que repone la luz que no se traza.
        //
        // No puede ser una constante: con las lámparas apagadas no hay luz
        // múltiple que reponer, y una constante pintaría de gris un edificio
        // que tiene que estar negro. Sale de la escena — potencia por área
        // emisora, repartida por lo que esa luz tiene que iluminar — así que
        // va sola con cuántas salas encendiste.
        //
        // Las chispas quedan fuera a propósito. Duran un segundo y medio y
        // vuelan: su luz múltiple no da tiempo a asentarse en la sala, y
        // meterlas haría parpadear el fondo entero al disparar una ráfaga.
        let potencia = 0;
        for (const luz of near) {
            const area = Math.max(
                (luz.max.x - luz.min.x) * (luz.max.z - luz.min.z), 1e-4);
            const brillo = (luz.emissive[0] + luz.emissive[1] + luz.emissive[2]) / 3;
            potencia += brillo * area;
        }
        tailAmbient = TAIL_AMBIENT_K * potencia * tailScale;
    }

    // --- The player -------------------------------------------------------
    const spawn = spawnPoint(WORLD_SEED);
    const player = new FirstPerson({
        position: { x: spawn.x, y: 0, z: spawn.z },
        yaw: 35,
        // No bounds: that is the whole point. The only thing that stops you is
        // a wall, and there is always another room past it.
        bounds: null,
        speed: 2.6,
        runSpeed: 5.2,
    });

    // --- The renderer -----------------------------------------------------
    // Two programs, identical but for how many lamps each samples per bounce.
    // Compiling twice costs some milliseconds once; asking one program to do
    // both costs every frame, because a loop bounded by a uniform runs every
    // iteration anyway.
    const traceMoving = new ScreenPass(gl, traceFragment(MOVING_LIGHT_SAMPLES));
    const traceStill = new ScreenPass(gl, traceFragment(STILL_LIGHT_SAMPLES));
    let trace = traceStill;
    // Set to pin one of the two programs regardless of what the camera is
    // doing. Only for measuring: comparing the two needs the still camera that
    // makes the comparison meaningful, and the automatic choice would quietly
    // hand back the still program both times.
    let forcedTrace = null;
    const present = new ScreenPass(gl, PRESENT_FRAGMENT);
    const atrous = new ScreenPass(gl, ATROUS_FRAGMENT);

    let heightIndex = 3;                // 360p de salida
    // Automático por defecto: no sé qué GPU tenés, y preguntártelo a ti o
    // adivinarlo yo son las dos peores opciones. Mide y se acomoda.
    let autoScale = true;
    const auto = createAutoScale({
        levels: TRACE_HEIGHTS,
        floor: AUTO_FLOOR,
        ceiling: AUTO_CEILING,
        dropPatience: AUTO_DROP_PATIENCE,
        climbPatience: AUTO_CLIMB_PATIENCE,
    });
    let bounces = 3;
    let exposure = 1.0;
    let debug = 0;
    let useGrid = true;
    let samples = 0;
    let shift = 1;            // cuánto se movió la imagen este fotograma
    let smoothing = 1;        // 0 = sin suavizado al mover, 1 = todo el que haya
    let previousView = null;
    // Arranca como si llevaras un rato quieto, que es la verdad: la página
    // acaba de abrirse y nadie se ha movido. Empezando en cero, los primeros
    // 0,3 s se trazaban dos escalones por debajo de lo pedido — invisible al
    // jugar y suficiente para que una prueba que mide la resolución al cargar
    // leyera un número que no era el suyo.
    let quietFor = STILL_BEFORE_SHARP;
    let lastBlend = 1;        // lo que usó el último fotograma, para los tests
    let frame = 0;
    let targets = null;
    let guideTarget = null;
    let filterTargets = null;
    // The guide depends only on where the camera is, so standing still it is
    // drawn once and then not again. That is what makes it nearly free.
    let guideStale = true;
    // Cuántas muestras se promedian como mucho. Sin tope, quedarse quieto
    // converge para siempre, que es lo que hace esto; con tope en 1, cada
    // fotograma es una muestra nueva y se ve lo que de verdad sale de una sola.
    const SAMPLE_CAPS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, Infinity];
    let maxSamples = Infinity;
    let fresh = true;
    let denoise = true;
    let denoiseStrength = 1;
    // Cuánto aguanta el filtro antes de apagarse solo. La fuerza efectiva es
    // denoiseStrength * min(1, fade/(muestras+4)): a muestras bajas va a tope,
    // y según converge la imagen se retira, porque filtrar algo que ya no tiene
    // ruido sólo le quita detalle.
    let denoiseFade = 20;
    // Multiplicador de lo tolerante que es el filtro con las diferencias de
    // color. Más alto = pasa por encima de bordes de verdad; más bajo = los
    // respeta y deja pasar más ruido. Perilla de medida: el valor bueno se
    // busca contra una imagen convergida, no a ojo.
    let denoiseEdge = 1;
    let lastShown = null;       // lo último que fue a pantalla: filtrado o no
    let guideDraws = 0;
    let read = 0;                       // which target holds the history

    // Nunca más alto que el lienzo: trazar más píxeles de los que se van a
    // mostrar es pagar por detalle que el blit tira.
    // La altura del búfer de trazado. Mientras te movés baja unos escalones:
    // la imagen se tira al fotograma siguiente de todas formas, así que lo que
    // se compra con esos píxeles es fluidez y lo que se paga es un detalle que
    // no da tiempo a mirar.
    let lowered = false;
    const traceHeight = () => {
        const i = lowered ? Math.max(0, heightIndex - MOVING_DROP) : heightIndex;
        return Math.max(16, Math.min(canvas.height, TRACE_HEIGHTS[i]));
    };
    const traceWidth = () =>
        Math.max(16, Math.round(traceHeight() * (canvas.width / Math.max(1, canvas.height))));

    function makeTargets() {
        if (targets) for (const t of targets) t.dispose();
        if (guideTarget) guideTarget.dispose();
        if (filterTargets) for (const t of filterTargets) t.dispose();
        const options = { width: traceWidth(), height: traceHeight(), precision: "float", filter: "linear" };
        targets = [new RenderTarget(gl, options), new RenderTarget(gl, options)];
        for (const t of targets) t.clear(0, 0, 0, 1);
        // The guide is read a texel at a time at exact coordinates, never
        // between them, so linear filtering of it would only ever invent
        // normals halfway between two walls.
        guideTarget = new RenderTarget(gl, { ...options, filter: "nearest" });
        filterTargets = [new RenderTarget(gl, options), new RenderTarget(gl, options)];
        guideStale = true;
        samples = 0;
        return targets[0].precision;
    }
    const precision = makeTargets();

    // The first window. Down here and not beside the player, because rebuilding
    // resets the accumulation counter and that counter is declared above — a
    // call any earlier walks into its temporal dead zone.
    rebuildWorld(cellAt(spawn.x, spawn.z, WORLD_SEED));

    // Dispara una bengala: un rayo desde el ojo, y donde choca se queda clavada
    // una brasa que sigue alumbrando aunque te vayas. Es la otra mitad de tener
    // la luz apretada con el dedo — podés sembrar el camino y mirar atrás.
    //
    // El rayo se traza en JS y no en el shader a propósito: lo que el shader
    // sabe es de qué color sale un píxel, y dónde cayó un disparo no es una
    // pregunta sobre un píxel. Es el mismo test de rebanadas, en la CPU, sobre
    // las mismas cajas.
    // La llave que tenés a mano, o null. Tiene que estar cerca Y más o menos
    // delante: pulsar una que quedó a tu espalda se lee como que el botón hace
    // magia, y este juego vive de que creas lo que ves.
    function switchInReach() {
        if (!world.switches) return null;
        const f = player.forward;
        let best = null;
        let bestD = SWITCH_REACH;
        for (const sw of world.switches) {
            if (litRooms.has(sw.id)) continue;
            const dx = sw.x - player.position.x;
            const dz = sw.z - player.position.z;
            const d = Math.hypot(dx, dz);
            if (d >= bestD) continue;
            if ((dx * f.x + dz * f.z) / Math.max(d, 1e-4) < 0.25) continue;
            // Y del lado bueno de la pared: una placa se toca por su cara, no
            // desde la sala de al lado con el tabique en medio.
            if (dx * sw.nx + dz * sw.nz > 0) continue;
            best = sw;
            bestD = d;
        }
        return best;
    }

    function flipSwitch() {
        const sw = switchInReach();
        if (!sw || won) return false;
        litRooms.add(sw.id);
        sounds.click({ x: sw.x, y: sw.y, z: sw.z });
        // Y lo oye. Encender una luz es el ruido más grande que podés hacer
        // acá dentro, y tiene que costarte algo: el juego entero es esa
        // moneda, y una llave gratis lo dejaría sin cara ni cruz.
        rebuildWorld(windowCell);
        if (litRooms.size >= GOAL) {
            won = true;
            shades.forget();
            packFigures();
            sounds.stopChirps();
            showOverlay("La planta está encendida",
                `Encendiste ${GOAL} salas en ${elapsed.toFixed(0)} s. `
                + `Viste ${shades.timesSeen} ${shades.timesSeen === 1 ? "presencia" : "presencias"}`
                + `${shades.timesLit > 0 ? `, y ${shades.timesLit} se fueron en cuanto las miraste` : ""}.`);
        }
        refreshHud();
        return true;
    }

    function fireFlare() {
        if (!player) return false;
        const eye = eyePoint();
        const hit = castRay(world.boxes, eye, player.direction, 45);
        if (!hit) return false;
        flares.push(makeFlare(hit.point, hit.normal));
        // Las más viejas se apagan. El tope no es estético: cada bengala es una
        // caja y una luz, y las dos cosas tienen un sitio contado en el shader.
        while (flares.length > MAX_FLARES) flares.shift();
        rebuildWorld(windowCell);
        return true;
    }

    // Dispara una ráfaga. El mismo gesto que la bengala, pero en vez de clavar
    // una brasa suelta un cono de chispas que se van por su cuenta: lo que se
    // ve no es el dibujo de un rayo, es la pared iluminada por él mientras
    // pasa. Una chispa que se cuela por una puerta alumbra la sala de al lado.
    function fireBurst() {
        if (!player) return 0;
        const eye = eyePoint();
        const n = photons.fire(eye, player.direction, { count: MAX_PHOTONS });
        pickLights();
        resetAccumulation();
        return n;
    }

    // Donde va la linterna: un poco por debajo y al costado del ojo. Justo en
    // el ojo no se vería una sola sombra —cada una queda escondida detrás de lo
    // que la proyecta— y el edificio saldría plano.
    function torchAt(right, up) {
        const eye = player.position;
        return [
            eye.x + right.x * 0.22 - up.x * 0.14,
            eye.y + player.eyeHeight + right.y * 0.22 - up.y * 0.14,
            eye.z + right.z * 0.22 - up.z * 0.14,
        ];
    }

    function readFloatTarget(t) {
        const pixels = new Float32Array(t.width * t.height * 4);
        t.bind();
        gl.readPixels(0, 0, t.width, t.height, gl.RGBA, gl.FLOAT, pixels);
        RenderTarget.unbind(gl, canvas);
        return pixels;
    }

    function resetAccumulation() {
        samples = 0;
        // Y el primero reemplaza el búfer entero en vez de mezclarse con él.
        // Sin esto MIN_BLEND dejaba pasar el 85 % de la imagen vieja al primer
        // fotograma, y como una media 1/n no olvida nunca —la primera muestra
        // sigue pesando 1/n después de n— esa imagen, hecha con otra luz, otra
        // resolución u otro edificio, se quedaba dentro para siempre. Medido:
        // tras soltar la linterna quedaba el 7,6 % del fogonazo, encendido en
        // una sala a oscuras.
        fresh = true;
        // Anything that invalidates the accumulated image — a new window of
        // building, a different resolution — invalidates the guide with it.
        guideStale = true;
    }

    app.on("resize", () => {
        // Otra ventana es otro coste, así que lo que se aprendió de la anterior
        // ya no vale.
        auto.forget();
        makeTargets();
    });

    // --- Overlay ----------------------------------------------------------
    const fpsLabel = el("span", { textContent: "—" });
    const sampleLabel = el("span", { textContent: "0" });
    const lightsLabel = el("span", { textContent: "0 / 6" });
    const roomLabel = el("span", { textContent: "—" });
    const shadeLabel = el("span", { textContent: "—" });
    // La chapa no dice dónde están: decirlo sería quitar el juego. Dice
    // cuántas tenés cerca ahora y cuántas llevás vistas, que es lo que sabrías.
    const shadeChip = el("div", { className: "chip" }, [
        el("small", { textContent: "SOMBRAS" }), shadeLabel,
    ]);
    shadeChip.style.display = "none";
    app.addOverlay(el("div", { className: "hud" }, [
        el("div", { className: "chip" }, [el("small", { textContent: "LUCES" }), lightsLabel]),
        el("div", { className: "chip" }, [el("small", { textContent: "MUESTRAS" }), sampleLabel]),
        el("div", { className: "chip" }, [el("small", { textContent: "FPS" }), fpsLabel]),
        el("div", { className: "chip" }, [el("small", { textContent: "SALA" }), roomLabel]),
        shadeChip,
    ]));

    function refreshHud() {
        lightsLabel.textContent = `${litRooms.size} / ${GOAL}`;
        reachHint.classList.toggle("show", !won && switchInReach() !== null);
        shadeChip.style.display = presences ? "" : "none";
        if (presences) {
            shadeLabel.textContent = shades.present > 0
                ? `${shades.present} cerca`
                : `${shades.timesSeen} vistas`;
        }
    }

    const kRes = kv("Resolución de trazado");
    const kGrid = kv("Rejilla");
    const kBoxes = kv("Cajas en escena");
    const kRooms = kv("Salas");
    const kWindow = kv("Ventana");
    const kLights = kv("Luces");
    const kPrecision = kv("Acumulador");
    const kRenderer = kv("Dibuja");

    // Un paso por debajo de todo es el automático. Puesto ahí y no en un
    // interruptor aparte porque es el mismo eje: cuánto detalle, y "el que
    // aguante" es un valor de ese eje como cualquier otro.
    const scaleCtl = slider("Resolución", {
        min: -1, max: TRACE_HEIGHTS.length - 1, step: 1, value: -1,
        format: (v) => (v < 0
            ? `auto · ${traceHeight()}p`
            : `${TRACE_HEIGHTS[v]}p`),
        apply: (v) => {
            autoScale = v < 0;
            if (!autoScale) heightIndex = v;
            auto.forget();
            makeTargets();
            refreshStats();
        },
    });
    const bounceCtl = slider("Rebotes", {
        min: 1, max: 6, step: 1, value: bounces,
        format: (v) => String(v),
        apply: (v) => {
            bounces = v;
            auto.forget();   // otro coste por rayo, otro techo que aprender
            resetAccumulation();
        },
    });
    const smoothCtl = slider("Suavizado al mover", {
        min: 0, max: 1, step: 0.05, value: 1,
        format: (v) => (v === 0 ? "ninguno" : `${Math.round(v * 100)}%`),
        apply: (v) => { smoothing = v; },
    });
    const torchCtl = slider("Potencia de la linterna", {
        min: 0, max: 40, step: 1, value: 14,
        format: (v) => (v === 0 ? "apagada" : String(v)),
        apply: (v) => { torchPower = v; torchOn = v > 0; resetAccumulation(); },
    });
    const holdCtl = slider("Linterna", {
        min: 0, max: 1, step: 1, value: 1,
        format: (v) => (v ? "mientras apretás" : "siempre dada"),
        apply: (v) => { torchHold = v > 0; resetAccumulation(); },
    });
    const lampCtl = slider("Lámparas del techo", {
        min: 0, max: 1, step: 1, value: 0,
        format: (v) => (v ? "encendidas" : "apagadas"),
        apply: (v) => {
            lamps = v > 0;
            // Encenderlas es construir los paneles, así que hay que rehacer la
            // ventana: no son un uniforme, son geometría emisiva.
            rebuildWorld(windowCell);
            refreshStats();
        },
    });
    const samplesCtl = slider("Muestras", {
        min: 0, max: SAMPLE_CAPS.length - 1, step: 1, value: SAMPLE_CAPS.length - 1,
        format: (v) => (SAMPLE_CAPS[v] === Infinity ? "sin tope" : String(SAMPLE_CAPS[v])),
        apply: (v) => { maxSamples = SAMPLE_CAPS[v]; resetAccumulation(); },
    });
    const chirpCtl = slider("Canto de las sombras", {
        min: 0, max: 100, step: 5, value: 50,
        format: (v) => (v ? `${v} %` : "en silencio"),
        apply: (v) => { sounds.chirpVolume = v / 100; },
    });
    const stepCtl = slider("Tus pasos", {
        min: 0, max: 1, step: 1, value: 1,
        format: (v) => (v ? "se oyen" : "en silencio"),
        apply: (v) => { sounds.stepsOn = v > 0; },
    });

    // La cola. Se puede apagar para ver lo que repone: con ella en 0 y dos
    // rebotes, el rincón más oscuro de la sala se queda a un 11 % de la luz
    // que le toca.
    const tailCtl = slider("Luz que no se traza", {
        min: 0, max: 100, step: 5, value: 100,
        format: (v) => (v ? `${v} % estimada` : "sólo lo trazado"),
        apply: (v) => {
            tailScale = v / 100;
            tailGain = TAIL_GAIN * tailScale;
            pickLights();
            resetAccumulation();
        },
    });

    const denoiseCtl = slider("Quitar ruido", {
        min: 0, max: 1, step: 0.05, value: 1,
        format: (v) => (v === 0 ? "no" : `${Math.round(v * 100)}%`),
        apply: (v) => { denoiseStrength = v; denoise = v > 0; },
    });
    const exposureCtl = slider("Exposición", {
        min: 0.2, max: 3, step: 0.05, value: exposure,
        format: (v) => v.toFixed(2),
        apply: (v) => { exposure = v; },
    });

    // The debug views are not scaffolding left in by accident: in a renderer
    // where everything arrives as one colour, being able to ask "what did the
    // ray hit" and "what is direct light alone" is how you tell a geometry bug
    // from a shading one — and it is the clearest way to show what the bounces
    // are actually contributing.
    const modeCtl = select("Modo", [
        [0, "Solo"],
        [1, "Con sombras"],
    ], 1, (v) => {
        presences = v === 1;
        overlay.classList.remove("show");
        if (presences) startShades();
        else { sounds.stopChirps(); shades.forget(); packFigures(); resetAccumulation(); }
        refreshHud();
    });

    const viewCtl = select("Vista", [
        [0, "Imagen final"],
        [1, "Normales"],
        [2, "Albedo"],
        [3, "Distancia"],
        [4, "Solo luz directa"],
        [6, "Coste (cajas probadas)"],
    ], { value: 0, apply: (v) => { debug = +v; resetAccumulation(); } });

    const settings = el("div", { className: "settings" }, [
        el("h2", { textContent: "Trazado de rayos" }),
        modeCtl.row, scaleCtl.row, bounceCtl.row, torchCtl.row, holdCtl.row, lampCtl.row, samplesCtl.row,
        tailCtl.row, chirpCtl.row, stepCtl.row,
        denoiseCtl.row, smoothCtl.row, exposureCtl.row, viewCtl.row,
        kRenderer.row, kRes.row, kWindow.row, kBoxes.row, kRooms.row, kLights.row, kGrid.row,
        kPrecision.row,
        button("Rejilla de aceleración: activada", () => toggleGrid()),
        button("Reiniciar acumulación", () => resetAccumulation()),
        hint("Cada fotograma lanza un rayo por píxel y lo sigue por los rebotes. "
            + "Quedate quieto y la imagen se limpia sola: es el promedio de todas las muestras. "
            + "«Suavizado» reaprovecha el fotograma anterior mientras te movés: bajalo si preferís "
            + "grano a estela."),
    ]);
    app.addOverlay(settings);

    app.addOverlay(el("div", { className: "tools" }, [
        el("button", { title: "Ajustes (Tab)", textContent: "⚙", onclick: () => toggleSettings() }),
        el("button", { title: "Pantalla completa (F)", textContent: "⛶", onclick: () => app.toggleFullscreen() }),
    ]));

    const curtain = el("div", { className: "curtain" }, [
        el("h1", { textContent: "Las Salas" }),
        el("p", {
            className: "sub",
            textContent: "Un edificio a oscuras, sin final, y una linterna. La luz se traza rayo "
                + "a rayo: lo que ves fuera del haz es luz que rebotó en lo que sí alumbraste, "
                + "y por eso una pared roja tiñe de rojo la sala entera.",
        }),
        // La única pista que el juego da en texto, y hace falta: el canto
        // viene del sitio exacto donde está, y eso no sirve de nada si nadie
        // sabe que hay que escuchar.
        //
        // Lo que decía aquí describía al bicho que perseguía al jugador, que
        // dejó de existir dos versiones atrás. Se quedó porque nadie lee la
        // pantalla de entrada de su propio juego: se la salta a ciegas desde
        // la primera vez.
        el("p", {
            className: "sub",
            textContent: "No estás solo. Se asoman por los marcos y por las esquinas, se "
                + "quedan mirándote, y se van en cuanto te girás hacia ellas. Cada una "
                + "canta desde su sitio, así que con auriculares sabés dónde hay una "
                + "antes de verla.",
        }),
        el("div", { className: "go", textContent: "Hacé clic para entrar" }),
        el("div", { className: "touch", textContent: "Tocá para entrar · izquierda para moverte (dos toques y arrastrás: corrés) · derecha para mirar · LUZ encendida mientras la apretás · BENGALA la deja clavada" }),
        el("div", { className: "keys" }, [
            el("div", { className: "mouse" }, [
                el("kbd", { textContent: "W" }), el("kbd", { textContent: "A" }),
                el("kbd", { textContent: "S" }), el("kbd", { textContent: "D" }),
                document.createTextNode(" caminar · "),
                el("kbd", { textContent: "Shift" }), document.createTextNode(" correr · ratón para mirar"),
            ]),
            el("div", { className: "mouse" }, [
                document.createTextNode("Clic izquierdo "),
                document.createTextNode("(o "), el("kbd", { textContent: "Espacio" }), document.createTextNode(") "),
                document.createTextNode("la linterna, mientras lo apretás · clic derecho "),
                document.createTextNode("(o "), el("kbd", { textContent: "E" }), document.createTextNode(") "),
                document.createTextNode("clava una bengala donde apuntes"),
            ]),
            el("div", { style: "color:#c9a79c" }, [
                document.createTextNode("Se van en cuanto las mirás de frente, pero de reojo aguantan. "),
                document.createTextNode("Y si te acercás desaparecen antes de que llegues. "),
                document.createTextNode("No te tocan nunca: no vas a poder comprobar lo que viste."),
            ]),
            el("div", {}, [
                el("kbd", { textContent: "Tab" }), document.createTextNode(" ajustes (y encender las lámparas del techo) · "),
                el("kbd", { textContent: "F" }), document.createTextNode(" pantalla completa · "),
                el("kbd", { textContent: "Esc" }), document.createTextNode(" soltar el ratón"),
            ]),
        ]),
    ]);
    app.addOverlay(curtain);

    // El cartel de fin. Reusa la cortina en todo salvo que no explica nada:
    // lo único que querés saber cuando te alcanzan es cuánto aguantaste.
    // El aviso de que tenés una llave a mano. Sin él, un interruptor pegado a
    // la pared en una sala a oscuras es un rectángulo más: el jugador tiene
    // que saber que eso se toca antes de que sirva de nada que esté ahí.
    const reachHint = el("div", { className: "hint" }, [
        el("b", { textContent: "E" }),
        el("span", { textContent: "encender la sala" }),
    ]);
    // En el teléfono el propio aviso es el botón. Un cuarto botón en la
    // esquina estaría ahí siempre para algo que casi nunca se puede hacer, y
    // además taparía más de la mitad que mira.
    reachHint.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse") return;
        e.preventDefault();
        e.stopPropagation();
        flipSwitch();
    });
    app.addOverlay(reachHint);

    const overTitle = el("h2", { textContent: "Te alcanzó" });
    const overLine = el("div", { className: "line" });
    const overlay = el("div", { className: "over" }, [
        overTitle,
        overLine,
        el("div", { className: "again", textContent: "Hacé clic para volver a empezar" }),
    ]);
    // Mostrar el cartel SUELTA el ratón. Con el puntero capturado los clics
    // van al lienzo y no al cartel, así que había que apretar Escape primero y
    // recién entonces el clic reiniciaba. Desde dentro eso se lee como «hago
    // clic y no pasa nada», que es lo peor que puede hacer un botón.
    function showOverlay(title, line) {
        overTitle.textContent = title;
        overLine.textContent = line;
        overlay.classList.add("show");
        if (typeof document !== "undefined" && document.exitPointerLock && document.pointerLockElement) {
            document.exitPointerLock();
        }
    }
    overlay.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        restartGame();
        overlay.classList.remove("show");
        // Y volver a capturar el ratón, que es lo que haría el clic si no lo
        // hubiéramos parado aquí: si no, empezás la partida nueva sin poder
        // mirar alrededor hasta que hagas otro clic.
        if (canvas && canvas.requestPointerLock) {
            try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch { /* da igual */ }
        }
    });
    app.addOverlay(overlay);


    function toggleSettings(on = !settings.classList.contains("show")) {
        settings.classList.toggle("show", on);
    }

    function toggleGrid(on = !useGrid) {
        useGrid = on;
        // The button is the second-to-last child of the settings card; find it
        // by what it says rather than by counting.
        const label = settings.querySelector("button");
        if (label) label.textContent = `Rejilla de aceleración: ${useGrid ? "activada" : "apagada"}`;
        resetAccumulation();
    }

    function refreshStats() {
        kGrid.v.textContent = `${grid.cells}×${grid.cells} · ${grid.averageCell.toFixed(1)}/celda + ${grid.bigCount}`;
        kWindow.v.textContent = `${2 * WINDOW_RADIUS + 1}×${2 * WINDOW_RADIUS + 1} celdas · ${rebuildMs.toFixed(1)} ms`;
        kRes.v.textContent = `${traceWidth()} × ${traceHeight()}`;
        kBoxes.v.textContent = `${world.boxes.length} en la ventana`;
        const alturas = world.rooms.map((r) => r.height);
        kRooms.v.textContent = `${world.rooms.length} · techos ${Math.min(...alturas).toFixed(1)}–${Math.max(...alturas).toFixed(1)} m`;
        kLights.v.textContent = `${litCount} de ${world.lights.length} en la ventana`;
        kPrecision.v.textContent = precision === "float" ? "float 32 bits"
            : precision === "half" ? "float 16 bits" : "8 bits (sin precisión)";
        // Lo primero que hay que saber cuando esto va lento, y lo único que no
        // se puede deducir mirando la imagen. Un navegador sin aceleración no
        // falla: cae a un rasterizador por software y sigue, cien veces más
        // despacio, sin decir nada.
        const r = app.renderer;
        kRenderer.v.textContent = r.software === true ? `${r.short} — POR SOFTWARE, sin GPU`
            : r.software === false ? r.short
            : `${r.short} (el navegador no dice si es la GPU)`;
        kRenderer.v.style.color = r.software === true ? "#e6a15e" : "";
        kRenderer.v.title = r.text;
    }
    refreshStats();

    // --- Input ------------------------------------------------------------
    player.bindMouse(canvas, { onLockChange: (locked) => curtain.classList.toggle("hide", locked) });

    app.keyboard
        .on("Tab", () => toggleSettings())
        .on("f", () => app.toggleFullscreen())
        .on("r", () => resetAccumulation())
        // E es contextual: con una llave a mano la pulsa, y si no, tira una
        // bengala. No es ambiguo en la práctica porque el aviso en pantalla
        // dice cuál de las dos cosas va a pasar — y si de verdad querés una
        // bengala pegado a un interruptor, el botón derecho sigue tirándola.
        .on("e", () => { if (!flipSwitch()) fireFlare(); })
        .on("q", () => fireBurst());

    // El ratón: izquierdo sostenido es el fogonazo, derecho dispara una
    // bengala. El izquierdo es también el que pide la captura del puntero, así
    // que el primer click de todos enciende la luz un momento de paso — lo cual
    // es exactamente lo que uno quiere que pase al entrar a un sitio a oscuras.
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "mouse") return;
        if (e.button === 0) mouseFlash = true;
        else if (e.button === 2) { e.preventDefault(); fireFlare(); }
        else if (e.button === 1) { e.preventDefault(); fireBurst(); }
    });
    // En window y no en el canvas: soltar el botón fuera del lienzo tiene que
    // apagar la luz igual, o se queda encendida para siempre.
    window.addEventListener("pointerup", (e) => { if (e.button === 0) mouseFlash = false; });
    window.addEventListener("blur", () => { mouseFlash = false; });

    // Dragging the canvas also looks around, for a tap-and-swipe that never
    // touches the sticks. Pointer lock is a mouse idea and does not exist on a
    // phone, so this is the only way a finger can turn the head.
    let dragging = null;
    canvas.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse") return;
        dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
        curtain.classList.add("hide");
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!dragging || e.pointerId !== dragging.id) return;
        player.look((e.clientX - dragging.x) * 1.6, (e.clientY - dragging.y) * 1.6);
        dragging.x = e.clientX;
        dragging.y = e.clientY;
    });
    for (const event of ["pointerup", "pointercancel"]) {
        canvas.addEventListener(event, () => { dragging = null; });
    }

    // Two sticks, which is what a first-person game on a phone wants: four
    // arrow buttons can say "forward" but not "forward and a bit left", and
    // they cannot say how fast at all.
    // Media pantalla cada uno, y el stick donde pongas el dedo. Un disco
    // clavado en la esquina hay que encontrarlo antes de moverse, y en un
    // juego a oscuras eso es mirarte el pulgar en vez de mirar la sala.
    // Dos toques y arrastrás: corrés. En un teléfono no hay ninguna tecla
    // que apretar a la vez, así que el aviso es el gesto.
    const moveStick = app.touch.zoneStick("left", { label: "mover", doubleTap: true });
    const lookStick = app.touch.zoneStick("right", { label: "mirar" });
    // Y los dos botones, en columna encima del stick de mirar: es donde cae el
    // pulgar derecho cuando lo levanta. El de luz es un pedal y entra en el set
    // de teclas pulsadas del teclado, así que el dedo y la barra espaciadora
    // son literalmente la misma tecla en vez de dos caminos que hay que
    // mantener de acuerdo.
    const flashBtn = app.touch.button("flash", "LUZ", "small label");
    const flareBtn = app.touch.button("flare", "BENGALA", "small label");
    const burstBtn = app.touch.button("burst", "RÁFAGA", "small label");
    app.touch.pad("right", [[burstBtn, flareBtn, flashBtn]], { touchOnly: true });
    app.touch.pedal(flashBtn, " ");
    app.touch.tap(flareBtn, () => fireFlare());
    app.touch.tap(burstBtn, () => fireBurst());

    // A screen that reports a mouse as well as a touch panel does not match
    // `pointer: coarse`, so the first real touch shows them anyway.
    app.stage.addEventListener("touchstart", () => {
        app.touch.showSticks(true);
        curtain.classList.add("hide");
    }, { once: true });

    // --- Frame ------------------------------------------------------------
    // Por reloj de pared, y no sumando dt. El motor acota dt a 0,05 s para que
    // un parón largo no atraviese paredes, lo cual está bien para la física y
    // es veneno para un cuentarrevoluciones: sumando ese dt acotado, diez
    // fotogramas de medio segundo cada uno suman 0,5 y se informan como 20 por
    // segundo. El contador no podía bajar de 20 ni aunque la cosa fuera a 2, y
    // durante un buen rato estuve midiendo el tope de la fórmula creyendo que
    // medía la máquina.
    let fpsSince = performance.now();
    let fpsFrames = 0;

    app.onUpdate((dt) => {
        // The sticks, when a thumb is on them. The look stick gives a rate in
        // degrees per second; the move stick gives a direction. Screen y grows
        // downward, so "up" on a stick is negative and gets flipped once here.
        if (lookStick.active) {
            player.turn(-lookStick.x * LOOK_SPEED * dt, -lookStick.y * LOOK_SPEED * dt);
        }
        const stickMove = moveStick.active ? { x: moveStick.x, z: -moveStick.y } : null;
        const antesDeAndar = { x: player.position.x, z: player.position.z };
        player.update(dt, {
            keyboard: app.keyboard,
            solids: world.boxes,
            move: stickMove,
            run: moveStick.boosted,
        });
        sounds.walked(Math.hypot(player.position.x - antesDeAndar.x, player.position.z - antesDeAndar.z));

        // El fogonazo. El botón táctil mete la barra espaciadora en el mismo
        // set que el teclado, así que aquí se preguntan las dos a la vez sin
        // saber cuál fue. Encender o apagar cambia toda la luz de la escena, y
        // lo acumulado hasta ahora es de la otra: hay que tirarlo.
        // Las chispas se mueven, así que lo acumulado hasta ahora es de una
        // escena con la luz en otro sitio. Hay que tirarlo — pero sin marcar la
        // guía del denoiser, porque la geometría no se ha movido ni un milímetro
        // y volver a trazarla sería pagar un rayo por píxel para nada.
        // Las presencias. Son geometría que se mueve, así que hay que tirar lo
        // acumulado Y marcar la guía: la guía son normales y profundidad, y
        // una figura que se asomó deja una guía que describe dónde no está.
        if (presences) {
            elapsed += dt;
            // Los oídos van donde la cámara, cada fotograma: de otro modo un
            // sonido se sitúa contra dónde estabas, no dónde estás, y girar la
            // cabeza no cambiaría de qué lado se oye.
            const ojo = eyePoint();
            app.audio.listener({ position: ojo, forward: player.direction, up: { x: 0, y: 1, z: 0 } });

            const antes = figCount;
            const paso = shades.update(dt, {
                perches: world.perches,
                boxes: world.boxes,
                eye: ojo,
                // Hacia dónde mirás. No la linterna: lo que las echa es que
                // te des la vuelta hacia ellas, con luz o sin ella.
                look: player.direction,
            });
            for (const donde of paso.appeared) sounds.shuffle(donde, ojo);
            sounds.updateChirps(ojo, shades.shades);
            packFigures();
            // Sólo cuando alguna se MOVIÓ, no cuando hay alguna. Una asomada
            // del todo y quieta es geometría estática: tratarla como
            // movimiento dejaba la imagen en siete muestras después de ocho
            // segundos sin mover un dedo, y todo el juego se veía a través
            // del ruido.
            if (paso.moved || figCount !== antes) {
                samples = Math.min(samples, SPARK_TRAIL);
                guideStale = true;
            }
        }

        if (photons.update(dt, world.boxes)) {
            pickLights();
            // Lo acumulado es de una escena con la luz en otro sitio, pero
            // tirarlo entero (samples = 0) deja la imagen en una sola muestra
            // para siempre mientras dure la ráfaga, y una sola muestra con el
            // quitarruidos a tope es una mancha. Un tope corto es lo correcto:
            // promedia los últimos fotogramas, que es a la vez menos ruido y
            // la estela de la chispa.
            samples = Math.min(samples, SPARK_TRAIL);
        }

        const quiereLuz = mouseFlash || app.keyboard.isDown(" ");
        if (quiereLuz !== flashing) {
            flashing = quiereLuz;
            resetAccumulation();
        }

        // Stream: the moment the player crosses into a new cell, rebuild the
        // window around them. Rebuilding on the cell boundary rather than on a
        // distance keeps the player at the centre of what exists, so the edge
        // of the window — where the building simply stops — is always several
        // rooms away and behind walls.
        const cell = cellAt(player.position.x, player.position.z, WORLD_SEED);
        if (cell.c !== windowCell.c || cell.r !== windowCell.r) {
            rebuildWorld(cell);
            refreshStats();
        }

        // How far the image moved, as a share of the screen. Rotation is
        // direct; a step is divided by a room-scale depth, because the same
        // step swings a near wall across the view and barely stirs a far one.
        const view = { x: player.position.x, z: player.position.z, yaw: player.yaw, pitch: player.pitch };
        if (!previousView) previousView = view;
        const turned = Math.abs(angleGap(view.yaw, previousView.yaw)) * Math.cos(view.pitch * Math.PI / 180)
            + Math.abs(view.pitch - previousView.pitch);
        const stepped = Math.hypot(view.x - previousView.x, view.z - previousView.z);
        shift = turned / CAMERA_FOV
            + ((stepped / REFERENCE_DEPTH) * 180 / Math.PI) / CAMERA_FOV;
        previousView = view;

        // Any movement at all invalidates every sample taken so far: they were
        // estimates of what a *different* camera saw.
        if (shift > 1e-5) {
            samples = 0;
            // The guide is a function of the camera, so it is only stale when
            // the camera moved.
            guideStale = true;
        }
        // Which lamps are near enough to be worth a shadow ray changes as you
        // walk. Only while moving: changing the set while standing still would
        // shift the lighting under a converging image.
        if (stepped > 0.25) pickLights();
        // One lamp while moving, four when still. Switching programs changes
        // the estimate's variance, not its mean, so the samples already
        // accumulated stay valid and nothing has to be thrown away.
        trace = forcedTrace ?? (shift > 1e-5 ? traceMoving : traceStill);

        // Y la resolución. Se cambia en la transición, no cada fotograma: son
        // cinco texturas que reasignar, y hacerlo al empezar a andar cuesta un
        // fotograma en el único momento en que nadie lo mira.
        if (shift > 1e-5) quietFor = 0; else quietFor += dt;
        // No depende de que el automático esté puesto: no es una preferencia
        // de resolución, es cómo se reparte el trabajo entre moverse y mirar.
        // Quien fija 900p a mano lo fija para mirar; mientras camina quiere lo
        // mismo que todos. Y el panel sigue enseñando el tamaño real.
        const quiereBaja = shift > 1e-5 || quietFor < STILL_BEFORE_SHARP;
        if (quiereBaja !== lowered) {
            lowered = quiereBaja;
            makeTargets();
            refreshStats();
        }

        frame += 1;
        fpsFrames += 1;
        const ahora = performance.now();
        const ventana = (ahora - fpsSince) / 1000;
        if (ventana >= 0.5) {
            const fps = fpsFrames / ventana;
            fpsLabel.textContent = String(Math.round(fps));
            fpsSince = ahora;
            fpsFrames = 0;

            // Lo que cuesta un fotograma, al stick de mover. Las ventanas del
            // doble toque se miden con sellos de tiempo de eventos que entrega
            // el hilo principal, y mientras dura un fotograma el hilo está
            // ocupado: con fotogramas largos, un toque de 70 ms llega como uno
            // de 478 y el gesto se vuelve imposible. Quien sabe lo que cuesta
            // un fotograma es esto, no el panel táctil.
            moveStick.pace(1000 / Math.max(fps, 0.05));

            // Resolución automática. Mide y se acomoda, en vez de que haya que
            // adivinar qué GPU hay debajo: el mismo número de píxeles es fluido
            // en una tarjeta dedicada y diapositivas en un rasterizador por
            // software, y desde aquí no hay forma de saber cuál te tocó.
            //
            // La banda muerta entre subir y bajar es ancha a propósito. Bajar
            // la resolución sube los fotogramas, así que un umbral único se
            // dispara a sí mismo: bajás porque ibas a 25, subís porque ahora
            // vas a 40, volvés a bajar. Eso es peor que quedarse en el malo,
            // porque cada cambio reconstruye las texturas y tira lo acumulado.
            // Mientras vuelan chispas no se toca la resolución. Una ráfaga
            // dura dos segundos y medio y cuesta lo que cuesta una sala con
            // las lámparas encendidas: dejar que el automático reaccione es
            // bajar la resolución por un fuego artificial y tardar cinco
            // segundos en devolverla. Lo que esta regla tiene que medir es el
            // reposo, no un transitorio que ya sabemos que se termina solo.
            // Ni mientras te movés: ahí la resolución ya está bajada a mano y
            // los fotogramas suben solos. Dejar que el automático lo lea sería
            // enseñarle que el nivel alto va fluido, subirlo, y descubrir al
            // pararte que no.
            if (autoScale && !photons.alive && !lowered) {
                // No trazar más alto que el lienzo: el detalle de más lo tira
                // el blit final, y se paga igual.
                let tope = TRACE_HEIGHTS.length - 1;
                while (tope > 0 && TRACE_HEIGHTS[tope] > canvas.height) tope--;
                autoSteps += 1;
                const siguiente = auto.step(heightIndex, fps, ventana, tope);
                if (siguiente !== heightIndex) {
                    heightIndex = siguiente;
                    makeTargets();
                    refreshStats();
                    scaleCtl.refresh();
                }
            }
        }
        sampleLabel.textContent = String(samples);

        roomLabel.textContent = roomNameAt(player.position);
        refreshHud();
    });

    // Where you are, in a building with no edges: the cell you are standing in
    // and how far you have come from where you started. A room name would be
    // meaningless — there is no list of rooms to be number seven of.
    function roomNameAt(p) {
        const cell = cellAt(p.x, p.z, WORLD_SEED);
        return `${cell.c},${cell.r}`;
    }

    // The engine draws whatever is in its entity list, and an entity is
    // anything with `draw`. This one ignores the camera it is handed and runs
    // the two passes itself.
    const renderer = {
        layer: 0,
        cullRadius: null,
        draw() {
            const width = targets[0].width;
            const height = targets[0].height;

            const camPos = eyePoint();
            const forward = player.direction;
            const worldUp = { x: 0, y: 1, z: 0 };
            const right = normalise(cross(forward, worldUp));
            const up = cross(right, forward);

            // Los dos pases ven la misma cámara, y tienen que verla igual: el
            // de presentación dibuja las chispas encima de lo que trazó el
            // primero, así que una diferencia de un solo uniforme pone el halo
            // de una chispa a un lado de donde está la chispa. Escritos dos
            // veces, eso es un error de copiar y pegar esperando a ocurrir.
            const camara = {
                uCamPos: [camPos.x, camPos.y, camPos.z],
                uCamForward: [forward.x, forward.y, forward.z],
                uCamRight: [right.x, right.y, right.z],
                uCamUp: [up.x, up.y, up.z],
                uTanHalfFov: Math.tan((CAMERA_FOV * Math.PI) / 360),
                uAspect: width / height,
            };

            // Standing still this is a running average, 1/n, which keeps
            // converging for as long as you stand there. Moving, it is set by
            // how far the image travelled: a slow pan keeps most of the history
            // and stays quiet, a flick keeps none of it and comes back sharp
            // and noisy. `smoothing` is the slider that scales the whole thing,
            // with 0 meaning "never reuse a frame" for anyone who would rather
            // have grain than any ghosting at all.
            // Quieto: una media 1/n, suavizada los primeros fotogramas por
            // MIN_BLEND. Pero nunca por debajo de 1/maxSamples, que es lo que
            // hace que el tope sea un tope: sin ese suelo, MIN_BLEND dejaba la
            // mezcla en 0,15 para cualquier tope de 6 o menos, así que pedir 1
            // muestra y pedir 4 daban exactamente la misma imagen.
            const base = fresh
                ? 1
                : shift > 1e-5
                    ? clamp(shift / SNAP, MIN_BLEND, 1)
                    : Math.max(Math.min(MIN_BLEND, 1 / (samples + 1)), 1 / maxSamples);
            const blend = 1 - (1 - base) * smoothing;
            lastBlend = blend;

            const history = targets[read];
            const write = targets[1 - read];

            // Menos rebotes mientras te movés. Moviéndote la imagen es una
            // muestra sola, borrosa y con el denoiser a tope: la luz indirecta
            // de un cuarto rebote no se ve, y cada rebote cuesta un rayo de
            // escena más los de sombra. Al parar vuelven todos y la imagen se
            // completa mientras converge, que es cuando se nota.
            trace.set({
                ...camara,
                uResolution: [width, height],
                uScene: sceneTexture,
                uSceneSize: [packed.width, packed.height],
                uBoxCount: world.boxes.length,
                uCells: cellTexture,
                uIndices: indexTexture,
                uGridOrigin: [grid.origin.x, grid.origin.z],
                uGridDims: [grid.cells, grid.cells],
                uCellSize: grid.cellSize,
                uIndexDims: [grid.indexWidth, grid.indexHeight],
                uUseGrid: useGrid ? 1 : 0,
                uBigBoxes: grid.bigData,
                uBigCount: grid.bigCount,
                uLightMin: lightMin,
                uLightMax: lightMax,
                uLightColor: lightColor,
                uLightCount: litCount,
                uSparkCount: sparkCount,
                uRoulette: roulette ? 1 : 0,
                uFigMin: figMin,
                uFigMax: figMax,
                uFigAlbedo: figAlbedo,
                uFigEmissive: figEmissive,
                uFigCount: figCount,
                uTorchPos: torchAt(right, up),
                uTorchDir: [forward.x, forward.y, forward.z],
                uTorchColor: torchOn && (!torchHold || flashing)
                    ? [TORCH_TINT[0] * torchPower, TORCH_TINT[1] * torchPower, TORCH_TINT[2] * torchPower]
                    : [0, 0, 0],
                uTorchCone: [
                    Math.cos((TORCH_INNER * Math.PI) / 180),
                    Math.cos((TORCH_OUTER * Math.PI) / 180),
                ],
                uTorchRadius: TORCH_RADIUS,
                uHistory: history,
                uBlend: blend,
                uFrame: frame,
                // Lo que avanza la secuencia estratificada de cada píxel en
                // este fotograma. Se calcula acá y no en el shader porque un
                // float de 32 bits que ya vale seis mil no tiene decimales que
                // dar, y la secuencia se degradaría a escalones justo cuando
                // más muestras llevás. En doble precisión esto es exacto
                // durante millones de fotogramas.
                // Lo que avanzan las dos parejas repartidas en este
                // fotograma. Se calcula acá y no en el shader porque un float
                // de 32 bits que ya vale seis mil no tiene decimales que dar,
                // y la secuencia se degradaría a escalones justo cuando más
                // muestras llevás. En doble precisión es exacto durante
                // millones de fotogramas.
                uJitter: SPREAD_ALPHAS.map((a) => (frame * a) % 1),
                uBounces: bounces,
                uTail: tailGain,
                uTailAmbient: [tailAmbient, tailAmbient, tailAmbient],
                // Casi negro. Con el edificio apagado, esto es todo lo que
                // hay donde no llega el haz, y cualquier cosa más clara se come
                // la oscuridad que hace que la linterna signifique algo.
                uSky: lamps ? [0.02, 0.025, 0.04] : [0.004, 0.005, 0.009],
                uDebug: debug,
            });
            // The guide, when the camera has moved since it was last drawn.
            // One primary ray per pixel, and standing still it is not drawn at
            // all — which is what keeps the denoiser from costing what it
            // saves.
            if (guideStale) {
                trace.set({ uDebug: 7 });
                trace.draw(guideTarget);
                guideDraws += 1;
                trace.set({ uDebug: debug });
                guideStale = false;
            }

            trace.draw(write);

            // Denoise: three à-trous passes, each reaching twice as far as the
            // last. How hard it filters falls off as the samples pile up —
            // there is nothing to clean in a converged image, and filtering it
            // anyway would only cost it detail. The debug views skip it: they
            // exist to be looked at as they are.
            let shown = write;
            // Baja según se acumulan muestras, pero no tan rápido como antes:
            // con el edificio a oscuras, lo que se ve fuera del haz es luz que
            // rebotó dos o tres veces, y eso sigue granulado mucho después de
            // que la pared iluminada esté limpia.
            const strength = denoise && debug === 0
                ? denoiseStrength * Math.min(1, denoiseFade / (samples + 4))
                : 0;
            if (strength > 0.01) {
                for (let pass = 0; pass < ATROUS_PASSES; pass++) {
                    const into = filterTargets[pass % 2];
                    atrous.set({
                        uImage: shown,
                        uGuide: guideTarget,
                        uResolution: [width, height],
                        uStride: 2 ** pass,
                        uPhiNormal: 48,
                        uPhiDepth: 0.12,
                        // Lo tolerante que es el filtro con las diferencias
                        // de color, y la constante que más decide si la imagen
                        // se ve sucia o emborronada.
                        //
                        // Tiene que ser flojo cuando hay ruido y firme cuando
                        // no, y la razón es que mide lo mismo en los dos casos:
                        // con una muestra, la diferencia de color entre dos
                        // vecinos ES ruido, y respetarla es proteger bordes que
                        // no existen y no limpiar nada; con sesenta es textura
                        // de la pared, y pasarle por encima la aplana.
                        //
                        // Medido contra una imagen convergida, barriendo un
                        // multiplicador sobre esta expresión, el valor que menos
                        // error da en cada caso:
                        //
                        //    muestras   conviene   esta expresión da
                        //      1-2        >= 5,6        5,6
                        //      8          ~0,5          0,60
                        //     24          ~0,35         0,37
                        //     60          ~0,35         0,35
                        //
                        // Eso no es una recta en 1/(n+1): con esa forma, acertar
                        // en 8 deja el de 1 muestra cinco veces demasiado firme,
                        // y ahí un filtro firme no limpia nada —medido, 0,187 de
                        // error contra 0,189 sin filtro ninguno— porque lo único
                        // que hay entre dos vecinos es ruido.
                        //
                        // El caso de 1-2 muestras no es una curiosidad: es
                        // exactamente en el que está la imagen mientras caminás,
                        // porque el contador vuelve a cero cada fotograma que la
                        // cámara se mueve. Medido contra la forma anterior, en
                        // ese estado las dos dan lo mismo (0,02738 contra
                        // 0,02739) y ésta gana en todos los demás.
                        // Por eso el término cae con el CUADRADO. Con la forma
                        // anterior —1,6 + 8/(n+1)— el suelo era cinco veces más
                        // alto de la cuenta y a partir de unas pocas muestras
                        // dejaba pasar sólo el 30-40 % de la textura real de una
                        // pared; con ésta pasa el 56 % a 20 muestras, y a una
                        // muestra limpia igual que antes.
                        uPhiColor: (0.34 + 21 / ((samples + 1) * (samples + 1))) * denoiseEdge,
                        uStrength: strength,
                    });
                    atrous.draw(into);
                    shown = into;
                }
            }

            lastShown = shown;

            RenderTarget.unbind(gl, canvas);
            present.set({
                ...camara,
                uImage: shown,
                uExposure: exposure,
                uGuide: guideTarget,
                uSparkPos: sparkPos,
                uSparkColor: sparkColor,
                uSparkCount: glowOn ? sparkCount : 0,
            });
            present.draw(null);

            read = 1 - read;
            // Con tope, el contador se queda ahí, y como la mezcla sale de él
            // (1/n) lo que pasa a partir de entonces es una media móvil sobre
            // las últimas n muestras en vez de una media de todas. Sin tope es
            // lo de siempre: una media que no para de converger.
            samples = Math.min(samples + 1, maxSamples);
            fresh = false;
        },
    };
    app.add(renderer);

    // Y las presencias empiezan encendidas.
    //
    // Esto estuvo detrás del engranaje, en un desplegable, apagado por defecto.
    // Se reportó tres veces como «nunca apareció» y las tres veces busqué el
    // fallo en lo que había en la oscuridad. Había fallos de verdad y los
    // arreglé, y seguía sin aparecer, porque en un teléfono nadie abre un
    // panel de ajustes a buscar un modo que no sabe que existe. Un juego que
    // hay que encender no es un juego: es una opción.
    presences = true;
    startShades();
    refreshHud();

    // Debug handle for the console and the test suite.
    window.raptorSalas = {
        app, player, present,
        get trace() { return trace; },
        get samples() { return samples; },
        get bounces() { return bounces; },
        set bounces(v) { bounces = v; resetAccumulation(); },
        get traceHeight() { return TRACE_HEIGHTS[heightIndex]; },
        get tail() { return tailGain; },
        set tail(v) { tailGain = Math.max(0, v); resetAccumulation(); },
        get tailAmbient() { return tailAmbient; },
        set tailAmbient(v) { tailAmbient = Math.max(0, v); resetAccumulation(); },
        get autoScale() { return autoScale; },
        get autoCap() { return TRACE_HEIGHTS[auto.cap]; },
        setScale: (i) => {
            autoScale = i < 0;
            if (!autoScale) heightIndex = Math.max(0, Math.min(TRACE_HEIGHTS.length - 1, i));
            auto.forget();
            makeTargets();
            refreshStats();
        },
        // El tamaño real del búfer, no el pedido. Devuelve [ancho, alto]: hubo
        // un rato en que había DOS de estos en este mismo objeto, uno
        // devolviendo un array y otro un {width, height}. JavaScript acepta la
        // clave repetida sin decir nada y gana la última, así que la mitad de
        // lo que medía con esto leía undefined y afirmaba cero sobre cero.
        get traceSize() { return [targets[0].width, targets[0].height]; },
        get frameCount() { return frame; },
        get lowered() { return lowered; },
        get precision() { return precision; },
        resetAccumulation, toggleSettings, toggleGrid,
        get grid() { return grid; },
        setGrid(cells) { gridCells = cells; rebuildWorld(windowCell); refreshStats(); return grid; },
        get world() { return world; },
        get seed() { return WORLD_SEED; },
        cellAt(x, z) { return cellAt(x, z, WORLD_SEED); },
        get windowCell() { return windowCell; },
        rebuildWorld, WORLD_SEED, WINDOW_RADIUS,
        get torchPower() { return torchPower; },
        set torchPower(v) { torchPower = Math.max(0, v); torchOn = torchPower > 0; resetAccumulation(); },
        get lamps() { return lamps; },
        set lamps(v) { lamps = !!v; rebuildWorld(windowCell); },
        fireFlare,
        flipSwitch,
        switchInReach,
        // `litCount` ya existe más abajo y significa otra cosa —cuántas luces
        // muestrea el shader—, y una clave repetida en un objeto no es un
        // error en JavaScript: gana la última, en silencio. Es la segunda vez
        // que ese choque me manda a buscar un fallo que no existía.
        get litRoomCount() { return litRooms.size; },
        get goal() { return GOAL; },
        get won() { return won; },
        fireBurst,
        photons,
        clearBurst() { photons.clear(); pickLights(); resetAccumulation(); },
        // Sólo para medir: separa lo que cuesta ver las chispas de lo que
        // cuesta que alumbren. Son dos pases distintos y conviene saber cuál.
        get litCount() { return litCount; },
        castRay,
        startShades,
        restartGame,
        get presences() { return presences; },
        set presences(v) {
            presences = !!v;
            overlay.classList.remove("show");
            if (presences) startShades(); else { sounds.stopChirps(); shades.forget(); packFigures(); resetAccumulation(); }
            refreshHud();
        },
        get shades() { return shades; },
        get elapsed() { return elapsed; },
        get figureBoxCount() { return figCount; },
        get roulette() { return roulette; },
        set roulette(v) { roulette = !!v; resetAccumulation(); },
        get autoSteps() { return autoSteps; },
        // Olvidar el techo aprendido. Sin esto, una prueba que sube la
        // resolución a mano choca con el tope que el automático aprendió un
        // momento antes, y el automático no vuelve a subir nunca.
        autoForget() { auto.forget(); },
        get glow() { return glowOn; },
        set glow(v) { glowOn = !!v; },
        get flares() { return flares; },
        clearFlares() { flares = []; rebuildWorld(windowCell); },
        get torchHold() { return torchHold; },
        set torchHold(v) { torchHold = !!v; resetAccumulation(); },
        get flashing() { return flashing; },
        set flashing(v) { mouseFlash = !!v; },
        get maxSamples() { return maxSamples; },
        set maxSamples(v) { maxSamples = v > 0 ? v : Infinity; resetAccumulation(); },
        get denoise() { return denoise; },
        set denoise(v) { denoise = !!v; },
        get denoiseStrength() { return denoiseStrength; },
        set denoiseStrength(v) { denoiseStrength = Math.max(0, Math.min(1, v)); },
        get denoiseFade() { return denoiseFade; },
        set denoiseFade(v) { denoiseFade = Math.max(0, v); },
        get denoiseEdge() { return denoiseEdge; },
        set denoiseEdge(v) { denoiseEdge = Math.max(0.01, v); },
        get guide() { return guideTarget; },
        get guideDraws() { return guideDraws; },
        // Lo que fue a pantalla, ya filtrado. `readTarget` da el acumulado, que
        // es la entrada del filtro y no su salida.
        readShown() { return readFloatTarget(lastShown ?? targets[read]); },
        readGuide() { return readFloatTarget(guideTarget); },
        // Para medir: cuántas lámparas se muestrean para luz directa. Cada una
        // cuesta un rayo de sombra por rebote y por píxel, así que es la
        // perilla que más dice sobre dónde se va el tiempo.
        get lights() { return litCount; },
        setLights(n) {
            pickLights();
            litCount = Math.max(0, Math.min(litCount, Math.round(n)));
            resetAccumulation();
            return litCount;
        },
        get rebuildMs() { return rebuildMs; },
        get lightSamples() { return trace === traceMoving ? MOVING_LIGHT_SAMPLES : STILL_LIGHT_SAMPLES; },
        setLightSamples(n) {
            forcedTrace = n === null ? null : (n <= MOVING_LIGHT_SAMPLES ? traceMoving : traceStill);
            trace = forcedTrace ?? trace;
            resetAccumulation();
            return this.lightSamples;
        },
        get useGrid() { return useGrid; },
        set useGrid(v) { useGrid = !!v; resetAccumulation(); },
        get shift() { return shift; },
        get blend() { return lastBlend; },
        get smoothing() { return smoothing; },
        set smoothing(v) { smoothing = v; },
        sticks: null,   // relleno abajo, cuando existen
        get debug() { return debug; },
        set debug(v) { debug = v; resetAccumulation(); },
        get targets() { return targets; },
        // After draw() flips, `read` points at the buffer just written.
        readTarget() { return readFloatTarget(targets[read]); },
        MATERIAL,
        get state() {
            return {
                position: { ...player.position }, yaw: player.yaw, pitch: player.pitch,
                samples, bounces, boxes: world.boxes.length, lights: litCount,
                cell: { ...windowCell }, rebuildMs,
                shift, smoothing,
            };
        },
    };
    window.raptorSalas.sticks = { move: moveStick, look: lookStick };
});

// Small vector helpers. Not worth a module: three lines used in one place.
function cross(a, b) {
    return {
        x: a.y * b.z - a.z * b.y,
        y: a.z * b.x - a.x * b.z,
        z: a.x * b.y - a.y * b.x,
    };
}

function normalise(v) {
    const length = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / length, y: v.y / length, z: v.z / length };
}
