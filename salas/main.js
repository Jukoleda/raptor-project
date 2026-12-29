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
import { buildComplex, packScene, HEIGHT, MATERIAL } from "./level.js";
import { TRACE_FRAGMENT, PRESENT_FRAGMENT, MAX_LIGHTS } from "./tracer.js";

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
        position: absolute; top: 60px; right: 12px; z-index: 4; width: 266px; display: none;
        background: rgba(10, 14, 24, .92); border: 1px solid rgba(255, 255, 255, .14);
        border-radius: 12px; padding: 14px; backdrop-filter: blur(3px);
    }
    .settings.show { display: block; }
    .settings h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .09em; color: #8e9ab4; margin: 0 0 10px; }
    .settings .row { display: grid; grid-template-columns: 1fr 96px 34px; align-items: center; gap: 8px; margin: 9px 0; }
    .settings .row label { font-size: 12.5px; color: #c3cbdd; }
    .settings .row input[type=range] { width: 100%; }
    .settings .row .val { font-size: 12px; color: #8e9ab4; text-align: right; }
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
    .curtain kbd { background: #1b2234; border: 1px solid #38405a; border-bottom-width: 2px;
        border-radius: 4px; padding: 1px 6px; font-family: inherit; font-size: 11px; color: #cfd8f0; }
`;

const CAMERA_FOV = 70;   // grados, vertical
// How much of a moving frame is new. 1 would be raw noise every frame; this is
// an exponential average over roughly three.
const MOVING_BLEND = 0.34;
// Below this the image is mush; above it, a laptop GPU starts to crawl. The
// slider lives between them.
const SCALE_STEPS = [0.25, 0.35, 0.5, 0.7, 1.0];

App.boot({ title: "Las Salas", styles: STYLES, panel: false }, (app) => {
    const gl = app.gl;
    const canvas = app.canvas;
    app.watchResize({ maxPixelRatio: 2 });

    // --- The building -----------------------------------------------------
    const level = buildComplex({ cells: 3, seed: 20261229, extraDoors: 3 });
    const packed = packScene(level.boxes);
    const sceneTexture = dataTexture(gl, { ...packed, precision: "float" });

    // Lights travel as uniforms rather than in the scene texture: there are at
    // most a handful and the shader needs them as a list it can pick from, not
    // as boxes it would have to search for.
    const lights = level.lights.slice(0, MAX_LIGHTS);
    const lightMin = new Float32Array(MAX_LIGHTS * 3);
    const lightMax = new Float32Array(MAX_LIGHTS * 3);
    const lightColor = new Float32Array(MAX_LIGHTS * 3);
    lights.forEach((light, i) => {
        lightMin.set([light.min.x, light.min.y, light.min.z], i * 3);
        lightMax.set([light.max.x, light.max.y, light.max.z], i * 3);
        lightColor.set(light.emissive, i * 3);
    });

    // --- The player -------------------------------------------------------
    const player = new FirstPerson({
        position: { x: level.spawn.x, y: 0, z: level.spawn.z },
        yaw: 35,
        bounds: level.bounds,
        speed: 2.6,
        runSpeed: 5.2,
    });

    // --- The renderer -----------------------------------------------------
    const trace = new ScreenPass(gl, TRACE_FRAGMENT);
    const present = new ScreenPass(gl, PRESENT_FRAGMENT);

    let scaleIndex = 2;                 // 0.5 by default
    let bounces = 3;
    let exposure = 1.0;
    let debug = 0;
    let samples = 0;
    let moving = true;
    let frame = 0;
    let targets = null;
    let read = 0;                       // which target holds the history

    const traceWidth = () => Math.max(16, Math.floor(canvas.width * SCALE_STEPS[scaleIndex]));
    const traceHeight = () => Math.max(16, Math.floor(canvas.height * SCALE_STEPS[scaleIndex]));

    function makeTargets() {
        if (targets) for (const t of targets) t.dispose();
        const options = { width: traceWidth(), height: traceHeight(), precision: "float", filter: "linear" };
        targets = [new RenderTarget(gl, options), new RenderTarget(gl, options)];
        for (const t of targets) t.clear(0, 0, 0, 1);
        samples = 0;
        return targets[0].precision;
    }
    const precision = makeTargets();

    function resetAccumulation() {
        samples = 0;
    }

    app.on("resize", () => { makeTargets(); });

    // --- Overlay ----------------------------------------------------------
    const fpsLabel = el("span", { textContent: "—" });
    const sampleLabel = el("span", { textContent: "0" });
    const roomLabel = el("span", { textContent: "—" });
    app.addOverlay(el("div", { className: "hud" }, [
        el("div", { className: "chip" }, [el("small", { textContent: "MUESTRAS" }), sampleLabel]),
        el("div", { className: "chip" }, [el("small", { textContent: "FPS" }), fpsLabel]),
        el("div", { className: "chip" }, [el("small", { textContent: "SALA" }), roomLabel]),
    ]));

    const kRes = kv("Resolución de trazado");
    const kBoxes = kv("Cajas en escena");
    const kLights = kv("Luces");
    const kPrecision = kv("Acumulador");

    const scaleCtl = slider("Resolución", {
        min: 0, max: SCALE_STEPS.length - 1, step: 1, value: scaleIndex,
        format: (v) => `${Math.round(SCALE_STEPS[v] * 100)}%`,
        apply: (v) => { scaleIndex = v; makeTargets(); refreshStats(); },
    });
    const bounceCtl = slider("Rebotes", {
        min: 1, max: 6, step: 1, value: bounces,
        format: (v) => String(v),
        apply: (v) => { bounces = v; resetAccumulation(); },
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
    const viewCtl = select("Vista", [
        [0, "Imagen final"],
        [1, "Normales"],
        [2, "Albedo"],
        [3, "Distancia"],
        [4, "Solo luz directa"],
    ], { value: 0, apply: (v) => { debug = +v; resetAccumulation(); } });

    const settings = el("div", { className: "settings" }, [
        el("h2", { textContent: "Trazado de rayos" }),
        scaleCtl.row, bounceCtl.row, exposureCtl.row, viewCtl.row,
        kRes.row, kBoxes.row, kLights.row, kPrecision.row,
        button("Reiniciar acumulación", () => resetAccumulation()),
        hint("Cada fotograma lanza un rayo por píxel y lo sigue por los rebotes. "
            + "Quedate quieto y la imagen se limpia sola: es el promedio de todas las muestras."),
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
            textContent: "Un complejo de habitaciones iluminado trazando los rayos de luz uno a uno: "
                + "sombras suaves, color que rebota de una pared a otra, y un espejo que refleja "
                + "lo que no está en pantalla.",
        }),
        el("div", { className: "go", textContent: "Hacé clic para entrar" }),
        el("div", { className: "keys" }, [
            el("div", {}, [
                el("kbd", { textContent: "W" }), el("kbd", { textContent: "A" }),
                el("kbd", { textContent: "S" }), el("kbd", { textContent: "D" }),
                document.createTextNode(" caminar · "),
                el("kbd", { textContent: "Shift" }), document.createTextNode(" correr · ratón para mirar"),
            ]),
            el("div", {}, [
                el("kbd", { textContent: "Tab" }), document.createTextNode(" ajustes · "),
                el("kbd", { textContent: "F" }), document.createTextNode(" pantalla completa · "),
                el("kbd", { textContent: "Esc" }), document.createTextNode(" soltar el ratón"),
            ]),
        ]),
    ]);
    app.addOverlay(curtain);

    function toggleSettings(on = !settings.classList.contains("show")) {
        settings.classList.toggle("show", on);
    }

    function refreshStats() {
        kRes.v.textContent = `${traceWidth()} × ${traceHeight()}`;
        kBoxes.v.textContent = String(level.boxes.length);
        kLights.v.textContent = String(lights.length);
        kPrecision.v.textContent = precision === "float" ? "float 32 bits"
            : precision === "half" ? "float 16 bits" : "8 bits (sin precisión)";
    }
    refreshStats();

    // --- Input ------------------------------------------------------------
    player.bindMouse(canvas, { onLockChange: (locked) => curtain.classList.toggle("hide", locked) });

    app.keyboard
        .on("Tab", () => toggleSettings())
        .on("f", () => app.toggleFullscreen())
        .on("r", () => resetAccumulation());

    // Touch: drag anywhere to look, on-screen buttons to walk. Pointer lock is
    // a mouse idea and does not exist on a phone.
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

    const pad = {
        up: app.touch.button("adelante", "▲", "round"),
        down: app.touch.button("atras", "▼", "round"),
        left: app.touch.button("izq", "◀", "round"),
        right: app.touch.button("der", "▶", "round"),
    };
    app.touch.pedal(pad.up, "w");
    app.touch.pedal(pad.down, "s");
    app.touch.pedal(pad.left, "a");
    app.touch.pedal(pad.right, "d");
    app.touch.pad("left", [pad.left, pad.right]);
    app.touch.pad("right", [pad.up, pad.down]);

    // --- Frame ------------------------------------------------------------
    let fpsAccum = 0;
    let fpsFrames = 0;

    app.onUpdate((dt) => {
        player.update(dt, { keyboard: app.keyboard, solids: level.boxes });
        // Any movement at all invalidates every sample taken so far: they were
        // estimates of what a *different* camera saw.
        moving = player.moved;
        if (moving) samples = 0;

        frame += 1;
        fpsAccum += dt;
        fpsFrames += 1;
        if (fpsAccum >= 0.5) {
            fpsLabel.textContent = String(Math.round(fpsFrames / fpsAccum));
            fpsAccum = 0;
            fpsFrames = 0;
        }
        sampleLabel.textContent = String(samples);

        roomLabel.textContent = roomNameAt(player.position);
    });

    function roomNameAt(p) {
        const half = level.span / 2;
        const pitch = level.span / level.cells;
        const col = Math.min(level.cells - 1, Math.max(0, Math.floor((p.x + half) / pitch)));
        const row = Math.min(level.cells - 1, Math.max(0, Math.floor((p.z + half) / pitch)));
        return `${String.fromCharCode(65 + col)}${row + 1}`;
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

            const forward = player.direction;
            const worldUp = { x: 0, y: 1, z: 0 };
            const right = normalise(cross(forward, worldUp));
            const up = cross(right, forward);

            // Standing still this is a running average, 1/n, which keeps
            // converging for as long as you stand there. Moving, it is pinned
            // at a floor: the history then fades over about three frames rather
            // than being thrown away, and a little ghosting while you walk is
            // far easier to look at than fresh noise every frame. The floor
            // also smooths the moment you stop, which would otherwise show one
            // full-strength noisy frame before the average took over.
            const blend = moving ? MOVING_BLEND : Math.min(MOVING_BLEND, 1 / (samples + 1));

            const history = targets[read];
            const write = targets[1 - read];

            trace.set({
                uResolution: [width, height],
                uCamPos: [player.position.x, player.position.y + player.eyeHeight, player.position.z],
                uCamForward: [forward.x, forward.y, forward.z],
                uCamRight: [right.x, right.y, right.z],
                uCamUp: [up.x, up.y, up.z],
                uTanHalfFov: Math.tan((CAMERA_FOV * Math.PI) / 360),
                uAspect: width / height,
                uScene: sceneTexture,
                uSceneSize: [packed.width, packed.height],
                uBoxCount: level.boxes.length,
                uLightMin: lightMin,
                uLightMax: lightMax,
                uLightColor: lightColor,
                uLightCount: lights.length,
                uHistory: history,
                uBlend: blend,
                uFrame: frame,
                uBounces: bounces,
                uSky: [0.02, 0.025, 0.04],
                uDebug: debug,
            });
            trace.draw(write);

            RenderTarget.unbind(gl, canvas);
            present.set({ uImage: write, uExposure: exposure });
            present.draw(null);

            read = 1 - read;
            samples += 1;
        },
    };
    app.add(renderer);

    // Debug handle for the console and the test suite.
    window.raptorSalas = {
        app, level, player, trace, present,
        get samples() { return samples; },
        get bounces() { return bounces; },
        set bounces(v) { bounces = v; resetAccumulation(); },
        get scale() { return SCALE_STEPS[scaleIndex]; },
        setScale: (i) => { scaleIndex = i; makeTargets(); refreshStats(); },
        get traceSize() { return [targets[0].width, targets[0].height]; },
        get precision() { return precision; },
        resetAccumulation, toggleSettings,
        get debug() { return debug; },
        set debug(v) { debug = v; resetAccumulation(); },
        get targets() { return targets; },
        // After draw() flips, `read` points at the buffer just written.
        readTarget() {
            const t = targets[read];
            const pixels = new Float32Array(t.width * t.height * 4);
            t.bind();
            gl.readPixels(0, 0, t.width, t.height, gl.RGBA, gl.FLOAT, pixels);
            RenderTarget.unbind(gl, canvas);
            return pixels;
        },
        MATERIAL, HEIGHT,
        get state() {
            return {
                position: { ...player.position }, yaw: player.yaw, pitch: player.pitch,
                samples, bounces, boxes: level.boxes.length, lights: lights.length,
            };
        },
    };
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
