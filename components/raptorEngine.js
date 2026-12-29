// RaptorEngine owns the canvas, the WebGL context and the render loop. It is
// shape-agnostic: anything with a `draw()` method can be added as an entity and
// it will be drawn every frame. See components/shapes/ for the built-in shapes.
//
// A frame, in order: run the updaters, re-sort by layer if anything changed,
// clear, draw what is on screen, schedule the next one.

import Camera from "./camera.js";

// Qué hay de verdad detrás de un contexto WebGL. Un navegador que no puede
// usar la GPU —aceleración desactivada, tarjeta en lista negra, controlador que
// falta, una pestaña a la que se le perdió el contexto— no falla ni avisa: cae
// a un rasterizador por software y sigue dibujando, dos o tres órdenes de
// magnitud más despacio. Para algo que rasteriza sprites da igual; para un
// trazador de rayos es la diferencia entre jugar y mirar diapositivas, y la
// única forma de enterarse es preguntar.
//
// La extensión que da el nombre de verdad no está en todos los navegadores
// —algunos la esconden porque identifica el equipo— así que cuando falta se
// devuelve lo que diga RENDERER, que suele ser genérico. Por eso `software` es
// null y no false cuando no se sabe: no es lo mismo saber que no y no saber.
// El nombre crudo es para leerlo con lupa, no para una fila de un panel:
// ANGLE envuelve el del dispositivo en capas de fabricante, API, versión y
// driver, y eso ensancha la tarjeta hasta sacar las demás filas de la pantalla.
// Esto se queda con la parte que nombra el aparato.
export function shortRendererName(raw) {
    const crudo = String(raw || "").trim();
    if (!crudo) return "";

    // ANGLE envuelve el nombre del aparato en capas, y a veces se envuelve a sí
    // mismo: en Android lo normal es
    //   ANGLE (Samsung Electronics Co., Ltd., ANGLE ((Samsung Xclipse 540) on Vulkan 1.3.304), OpenGL ES 3.2)
    // o sea un ANGLE dentro de otro, y el fabricante con una coma en medio del
    // nombre, que es justo lo que rompe partir por comas. Se busca el ANGLE más
    // hondo, que es el que lleva el aparato, y se cuentan los paréntesis.
    let name = crudo;
    for (;;) {
        const desde = name.lastIndexOf("ANGLE (");
        if (desde < 0) break;
        const abre = desde + "ANGLE ".length;
        let hondo = 0;
        let cierra = -1;
        for (let i = abre; i < name.length; i++) {
            if (name[i] === "(") hondo++;
            else if (name[i] === ")" && --hondo === 0) { cierra = i; break; }
        }
        if (cierra < 0) break;
        name = name.slice(abre + 1, cierra).trim();
    }

    // "(Samsung Xclipse 540) on Vulkan 1.3.304": el aparato va delante del "on".
    const onApi = /^\((.+)\)\s+on\s+\S/is.exec(name);
    if (onApi) {
        name = onApi[1].trim();
    } else {
        // "fabricante, aparato, api": el del medio. Las comas hay que partirlas
        // contando profundidad, no con split.
        const partes = [];
        let hondo = 0;
        let desde = 0;
        for (let i = 0; i < name.length; i++) {
            const c = name[i];
            if (c === "(") hondo++;
            else if (c === ")") hondo--;
            else if (c === "," && hondo === 0) { partes.push(name.slice(desde, i)); desde = i + 1; }
        }
        partes.push(name.slice(desde));
        if (partes.length >= 3) name = partes[1].trim();
        // Y el aparato puede ir anidado una capa más, detrás de la API:
        // "Vulkan 1.3.0 (SwiftShader Device (Subzero))".
        const trasApi = /^(?:OpenGL(?: ES)?|Vulkan|Metal|Direct3D)\s*[\d.]*\s*\((.+)\)$/is.exec(name);
        if (trasApi) name = trasApi[1].trim();
    }

    const limpio = name
        .replace(/^ANGLE Metal Renderer:\s*/i, "")
        .replace(/\s*\(0x[0-9a-f]+\)/gi, "")
        .replace(/\s*Direct3D\d+.*$/i, "")
        .replace(/\s+(vs|ps)_\d+_\d+/gi, "")
        .replace(/\s*\b(Device|Driver)\b\s*(?=\(|$)/i, " ")
        .replace(/\s{2,}/g, " ")
        .trim();

    // Nunca vacío: un limpiador demasiado entusiasta que se lleva el nombre
    // entero es peor que no limpiar nada, porque deja la fila sin información y
    // sin forma de notarlo.
    return (limpio || name || crudo).slice(0, 52);
}

export function describeRenderer(gl) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(info
        ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER) || "");
    const vendor = String(info
        ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL)
        : gl.getParameter(gl.VENDOR) || "");
    const text = [vendor, name].filter(Boolean).join(" · ");
    const known = Boolean(info) || /swiftshader|llvmpipe|softpipe/i.test(text);
    return {
        name,
        short: shortRendererName(name) || vendor || "desconocido",
        vendor,
        text: text || "desconocido",
        exact: Boolean(info),
        software: known
            ? /swiftshader|llvmpipe|softpipe|software|microsoft basic|generic/i.test(text)
            : null,
    };
}

export default class RaptorEngine {
    constructor() {
        this.context = undefined;
        this.canvas = undefined;
        this.entities = [];

        // Per-frame update callbacks, each called as fn(deltaSeconds). Register
        // physics, animation, input, etc. here — they run before drawing.
        this.updaters = [];

        // The view onto the world. Defaults to the origin with zoom 1 (a no-op),
        // so scenes that ignore it render unchanged. Move/replace it to pan or
        // zoom; every entity is drawn through it. See components/camera.js.
        this.camera = new Camera();

        // Entities are drawn in layer order, low to high, and in insertion order
        // within a layer. The sort is lazy: it only happens when something is
        // added or a layer changes, not every frame.
        this._needsSort = false;

        // Skip entities that cannot be on screen. A map is usually much larger
        // than the view — the forest holds about 1400 sprites and shows fewer
        // than sixty of them — and the cheapest work is the work not done.
        //
        // Off by default: a scene that does something unusual with the camera,
        // or draws entities without a position, keeps working unchanged.
        this.culling = false;
        this.drawnLastFrame = 0;

        // 3D needs two things a 2D scene must not have. Depth testing, so a
        // near face hides a far one instead of whatever was drawn last winning;
        // and backface culling, so the inside of a solid is never rasterised.
        // Both off by default: in 2D, draw order *is* the depth, and a shape
        // has no inside.
        this.depthTest = false;
        this.backfaceCulling = false;

        this.running = false;
        this._lastTime = undefined;

        // Bound once, because requestAnimationFrame calls it detached.
        this.renderLoop = this.renderLoop.bind(this);
    }

    // Creates the canvas and WebGL context. Pass a `mount` element to place the
    // canvas inside it (e.g. an editor layout); defaults to document.body.
    createWindow(mount, { width = 800, height = 600 } = {}) {
        const canvas = document.createElement("canvas");
        canvas.id = "gameWindow";
        canvas.width = width;
        canvas.height = height;
        (mount || document.body).appendChild(canvas);

        const context = canvas.getContext("webgl");
        // Throwing beats the old alert(): a framework has no business opening a
        // modal, and returning with no context only moved the failure somewhere
        // less obvious.
        if (!context) throw new Error("Raptor: este navegador o equipo no soporta WebGL");

        this.canvas = canvas;
        this.context = context;
        this.renderer = describeRenderer(context);
        return this;
    }

    // --- Entities ---------------------------------------------------------

    // Registers a drawable entity. Returns it so calls can be chained.
    add(entity) {
        this.entities.push(entity);
        if (entity.layer) this._needsSort = true;
        // A shape can be re-layered long after it was added, and the engine has
        // to hear about it — otherwise the change would only take effect the
        // next time something else happened to trigger a sort.
        entity._onLayerChange = () => { this._needsSort = true; };
        return entity;
    }

    // Removes a previously added entity. Returns the engine for chaining.
    remove(entity) {
        const index = this.entities.indexOf(entity);
        if (index !== -1) {
            this.entities.splice(index, 1);
            entity._onLayerChange = null;
        }
        return this;
    }

    // Stable sort by layer: Array.prototype.sort is required to be stable since
    // ES2019, which is what keeps insertion order inside a layer.
    sortEntities() {
        this.entities.sort((a, b) => (a.layer || 0) - (b.layer || 0));
        this._needsSort = false;
        return this;
    }

    // Entities without a position or a radius are always drawn: "I do not know
    // where this is" must never mean "so do not draw it". The radius is a circle
    // around the shape that is guaranteed to contain it, so the test errs
    // towards drawing — a wrongly hidden shape pops in at the screen edge, which
    // is far worse than a few extra quads.
    isVisible(entity, bounds) {
        const radius = entity.cullRadius;
        if (radius === null || radius === undefined || !entity.position) return true;
        return entity.position.x + radius >= bounds.minX
            && entity.position.x - radius <= bounds.maxX
            && entity.position.y + radius >= bounds.minY
            && entity.position.y - radius <= bounds.maxY;
    }

    // --- Updaters ---------------------------------------------------------

    addUpdater(fn) {
        this.updaters.push(fn);
        return fn;
    }

    // Scenes come and go, and an updater left behind keeps moving things that
    // no longer exist.
    removeUpdater(fn) {
        const index = this.updaters.indexOf(fn);
        if (index !== -1) this.updaters.splice(index, 1);
        return this;
    }

    // --- GL state ---------------------------------------------------------

    // One-time GL state configuration. Runs once, not per frame.
    // The colour the frame is cleared to. In 3D it reads as the sky, so it is
    // worth being able to set it.
    setClearColor({ red = 0, green = 0, blue = 0, alpha = 1 } = {}) {
        this.clearColor = { red, green, blue, alpha };
        if (this.context) this.context.clearColor(red, green, blue, alpha);
        return this;
    }

    // Runs on every start(), not only the first, so a scene that switched the
    // engine into 3D and back gets the state it asked for.
    configure() {
        const gl = this.context;
        const { red = 0, green = 0, blue = 0, alpha = 1 } = this.clearColor || {};
        gl.clearColor(red, green, blue, alpha);

        if (this.depthTest) {
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
        } else {
            gl.disable(gl.DEPTH_TEST);
        }

        if (this.backfaceCulling) {
            gl.enable(gl.CULL_FACE);
            gl.cullFace(gl.BACK);
        } else {
            gl.disable(gl.CULL_FACE);
        }

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        return this;
    }

    clearScreen() {
        const gl = this.context;
        // Clearing colour but not depth leaves last frame's depth in place, and
        // then nothing new ever passes the test — a black screen with no error.
        gl.clear(gl.COLOR_BUFFER_BIT | (this.depthTest ? gl.DEPTH_BUFFER_BIT : 0));
        return this;
    }

    // --- The loop ---------------------------------------------------------

    // Configures GL state and starts the render loop. Calling it twice is safe:
    // a second loop would double every delta-time.
    start() {
        if (this.running) return this;
        this.configure();
        this.running = true;
        // Dropping the timestamp means the frame after a pause gets dt = 0
        // rather than "everything that happened while you were away".
        this._lastTime = undefined;
        requestAnimationFrame(this.renderLoop);
        return this;
    }

    // Stops scheduling frames. The last one stays on screen — nothing clears.
    stop() {
        this.running = false;
        return this;
    }

    // The visible rectangle in world units, or null when culling is off. Worked
    // out once per frame rather than per shape.
    viewBounds() {
        // A 3D camera has no flat view rectangle, so the 2D cull does not apply
        // to it. Meshes are skipped by their own camera's frustum, or not at all.
        if (!this.culling || !this.canvas || typeof this.camera.viewExtents !== "function") return null;
        const { halfW, halfH } = this.camera.viewExtents(this.canvas);
        return {
            minX: this.camera.x - halfW, maxX: this.camera.x + halfW,
            minY: this.camera.y - halfH, maxY: this.camera.y + halfH,
        };
    }

    // `now` is the timestamp requestAnimationFrame passes in, used to derive
    // delta-time.
    renderLoop(now) {
        if (!this.running) return;

        // Delta-time in seconds, clamped so a background tab / long stall does
        // not produce a huge jump that tunnels bodies through each other.
        let dt = this._lastTime === undefined ? 0 : (now - this._lastTime) / 1000;
        this._lastTime = now;
        if (dt > 0.05) dt = 0.05;

        // A copy: an updater is allowed to add or remove updaters — which is
        // exactly what happens when one of them switches scenes.
        for (const update of this.updaters.slice()) update(dt);

        if (this._needsSort) this.sortEntities();

        this.clearScreen();

        const bounds = this.viewBounds();
        let drawn = 0;
        for (const entity of this.entities) {
            if (bounds && !this.isVisible(entity, bounds)) continue;
            entity.draw(this.camera);
            drawn++;
        }
        this.drawnLastFrame = drawn;

        requestAnimationFrame(this.renderLoop);
    }
}
