// Raptor's test suite. Runs the generated pages in a real browser, because
// that is the only place a WebGL framework is actually true: a module can pass
// every unit test and still blank the page because two bundled files declared
// the same `const`.
//
//     node tools/test.mjs              todo
//     node tools/test.mjs keyboard     sólo los grupos que coincidan
//
// It needs Playwright and Chromium. If they are missing the suite says so and
// exits 0 rather than failing a checkout that simply has not installed them —
// `node tools/build.mjs --check` is the part that always runs.
//
// The graphics stack is software (SwiftShader), so this works headless on CI
// with no GPU.

import { readFile } from "fs/promises";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));

// Playwright ships as CommonJS, and a global install is not on the ESM
// resolution path — so fall back to `require`, which honours NODE_PATH.
async function loadPlaywright() {
    try {
        return await import("playwright");
    } catch {
        try {
            const { createRequire } = await import("module");
            return createRequire(import.meta.url)("playwright");
        } catch {
            return null;
        }
    }
}

const playwright = await loadPlaywright();
if (!playwright) {
    console.log("Playwright no está instalado — se omiten las pruebas de navegador.");
    console.log("Instálalo con:  npm i -D playwright && npx playwright install chromium");
    process.exit(0);
}
const { chromium, devices } = playwright;

// The build has to be current or the pages under test are stale.
const build = spawnSync(process.execPath, [join(root, "tools/build.mjs")], { encoding: "utf8" });
if (build.status !== 0) {
    console.error(build.stderr || build.stdout);
    process.exit(1);
}

let passed = 0;
const failures = [];
let group = "";

function ok(label, condition, detail = "") {
    if (condition) { passed++; console.log(`  ok   ${label}${detail ? " — " + detail : ""}`); }
    else { failures.push(`${group} › ${label}${detail ? " — " + detail : ""}`); console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`); }
}

const browser = await chromium.launch({
    args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
});

// Opens a generated page and collects anything the console complains about.
// `expect` is a regex for messages a demo provokes on purpose — the assets one
// loads a missing file to show the failure path, and the browser logs that. It
// is deliberately narrow: everything not matching still counts as a failure.
async function open(file, contextOptions = null, { expect = null } = {}) {
    const context = contextOptions ? await browser.newContext(contextOptions) : null;
    const page = context ? await context.newPage() : await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    const record = (text) => { if (!expect || !expect.test(text)) errors.push(text); };
    page.on("pageerror", (e) => record(String(e)));
    page.on("console", (m) => { if (m.type() === "error") record(m.text()); });
    await page.goto(`file://${join(root, file)}`);
    await page.waitForTimeout(900);
    return { page, context, errors };
}

// The assets demo points one entry at a file that does not exist, on purpose,
// so its failure path is visible. The browser logs that as a console error.
const EXPECTED_404 = /ERR_FILE_NOT_FOUND|no-existe\/(retrato|cartel)\.png/;

const suites = [];
// `corriendo` existe por un fallo que costó una ronda entera: dos suites se
// declararon DESPUÉS del bucle que las ejecuta. Se registraron, nadie las
// llamó, y el resumen dio «todo en verde» sin haberlas mirado. Un test que no
// corre es peor que no tenerlo, porque además dice que sí.
let corriendo = false;
const suite = (name, fn) => {
    if (corriendo) {
        throw new Error(`suite("${name}") se declaró después de que empezara la ejecución: `
            + "nunca se habría ejecutado, y el resumen habría dicho que todo está en verde. "
            + "Las suites se declaran antes del bloque Run, al final del archivo.");
    }
    suites.push({ name, fn });
};

// --- Every page boots, through the App shell ----------------------------

suite("pages", async () => {
    const pages = [
        ["engine.html", null], ["editor.html", "raptorEditor"], ["tanks.html", "raptorTanks"],
        ["dyno.html", "raptorDyno"], ["drive.html", "raptorDrive"],
        ["sprites.html", "raptorSprites"], ["assets.html", "raptorAssets"],
        ["bosque.html", "raptorBosque"], ["muro.html", "raptorMuro"],
        ["salas.html", "raptorSalas"],
    ];
    for (const [file, handle] of pages) {
        const { page, errors } = await open(file, null, { expect: EXPECTED_404 });
        const shape = await page.evaluate(() => ({
            app: !!document.querySelector("#app"),
            stage: !!document.querySelector("#stage"),
            canvas: !!document.querySelector("#stage canvas"),
            styles: !!document.getElementById("raptor-styles"),
            cards: document.querySelectorAll("#panel .card").length,
        }));
        ok(`${file} carga sin errores`, errors.length === 0, errors.join(" | "));
        ok(`${file} monta el shell de App`, shape.app && shape.stage && shape.canvas && shape.styles, JSON.stringify(shape));
        if (handle) {
            ok(`${file} expone window.${handle}`, await page.evaluate((h) => !!window[h], handle));
            // The game runs full-bleed with no side panel; everything else has one.
            // The two games run full-bleed with no side panel; everything else has one.
            if (file !== "bosque.html" && file !== "muro.html" && file !== "salas.html") {
                ok(`${file} construye el panel`, shape.cards > 0, `${shape.cards} tarjetas`);
            }
        }
        await page.close();
    }
});

// --- Keyboard: state, actions and the traps that used to bite -----------

suite("keyboard", async () => {
    const { page } = await open("dyno.html");
    const state = () => page.evaluate(() => {
        const k = window.raptorDyno.app.keyboard;
        return { held: [...k.held], down: k.isDown("w", "ArrowUp"), axis: k.axis("s", "w") };
    });

    await page.keyboard.down("w");
    await page.waitForTimeout(80);
    const down = await state();
    ok("una tecla pulsada entra en el conjunto", down.down && down.axis === 1, JSON.stringify(down));

    await page.waitForTimeout(900);
    ok("y mueve el coche de verdad", (await page.evaluate(() => window.raptorDyno.state.speed)) > 3);

    await page.keyboard.up("w");
    await page.waitForTimeout(120);
    ok("al soltarla sale", !(await state()).down);

    // An action must fire once per press, not once per auto-repeat.
    const shifts = await page.evaluate(async () => {
        window.raptorDyno.toggleMode();
        const before = window.raptorDyno.gearbox.gear;
        const kb = window.raptorDyno.app.keyboard;
        kb.press("x"); kb.press("x"); kb.press("x");
        await new Promise((r) => setTimeout(r, 50));
        return { before, after: window.raptorDyno.gearbox.gear };
    });
    ok("una acción ignora la repetición automática", shifts.after === shifts.before + 1, JSON.stringify(shifts));

    // Tabbing out never delivers the keyup: the key must not stay down.
    await page.keyboard.down("w");
    await page.waitForTimeout(60);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.waitForTimeout(60);
    ok("perder el foco suelta las teclas", (await state()).held.length === 0);
    await page.close();
});

// --- TouchPad: touch and keyboard must agree ----------------------------

suite("touch", async () => {
    const { page } = await open("dyno.html");
    const gas = page.locator("#stage .tbtn.gas");
    await gas.dispatchEvent("pointerdown");
    await page.waitForTimeout(500);
    const pressed = await page.evaluate(() => ({
        held: [...window.raptorDyno.app.keyboard.held],
        lit: document.querySelector(".tbtn.gas").classList.contains("on"),
        speed: window.raptorDyno.state.speed,
    }));
    ok("el pedal escribe en el mismo conjunto que el teclado", pressed.held.includes("gas"), JSON.stringify(pressed.held));
    ok("se enciende y acelera", pressed.lit && pressed.speed > 1, JSON.stringify(pressed));
    await gas.dispatchEvent("pointerup");
    await page.waitForTimeout(120);
    ok("al levantar el dedo se suelta", !(await page.evaluate(() => window.raptorDyno.app.keyboard.held.has("gas"))));
    await page.close();
});

// --- App lifecycle -------------------------------------------------------

suite("app", async () => {
    const { page } = await open("dyno.html");
    const distance = () => page.evaluate(() => window.raptorDyno.state.distance);
    await page.evaluate(() => { window.raptorDyno.throttle = 1; });
    await page.waitForTimeout(500);

    await page.evaluate(() => window.raptorDyno.app.pause());
    const paused = await distance();
    await page.waitForTimeout(400);
    ok("pause() detiene el bucle", Math.abs((await distance()) - paused) < 0.001, `${paused.toFixed(2)} m`);
    ok("running refleja el estado", (await page.evaluate(() => window.raptorDyno.app.running)) === false);

    await page.evaluate(() => window.raptorDyno.app.resume());
    await page.waitForTimeout(400);
    const after = await distance();
    ok("resume() lo reanuda", after > paused + 1, `${paused.toFixed(2)} → ${after.toFixed(2)} m`);
    // Resuming must not replay the paused seconds as one enormous step.
    ok("y no recupera el tiempo parado de golpe", after - paused < 30, `avanzó ${(after - paused).toFixed(2)} m`);
    await page.close();
});

// --- Fullscreen and synthesised audio ------------------------------------

suite("audio", async () => {
    const { page } = await open("dyno.html");
    ok("no hay AudioContext antes de un gesto",
        (await page.evaluate(() => !window.raptorDyno.sound.ctx)));

    await page.locator("#stage .tbtn.gas").dispatchEvent("pointerdown");
    await page.waitForTimeout(150);
    ok("un gesto lo arranca", (await page.evaluate(() => window.raptorDyno.sound.running)) === true);

    const pitch = async () => page.evaluate(() => ({
        rpm: window.raptorDyno.gearbox.engineRpm,
        expect: window.raptorDyno.sound.firingHz(window.raptorDyno.gearbox.engineRpm),
        gain: window.raptorDyno.sound.nodes.master.gain.value,
    }));
    const idle = await pitch();
    await page.evaluate(() => { window.raptorDyno.throttle = 1; });
    await page.waitForTimeout(1500);
    const revving = await pitch();
    ok("el tono sube con las vueltas", revving.expect > idle.expect + 5,
        `${idle.expect.toFixed(1)} → ${revving.expect.toFixed(1)} Hz`);
    ok("suena bajo carga", revving.gain > 0.001, `ganancia ${revving.gain.toFixed(4)}`);

    await page.evaluate(() => window.raptorDyno.toggleSound());
    await page.waitForTimeout(300);
    ok("silenciar lo calla", (await pitch()).gain < revving.gain * 0.05);

    // The engine no longer makes a context of its own: it shares the app's, so
    // one master volume reaches it and every sound effect alike.
    ok("el motor suena a través del mixer de la app",
        await page.evaluate(() => {
            const api = window.raptorDyno;
            return api.sound.mixer === api.app.audio && api.sound.ctx === api.app.audio.context;
        }));

    // And the master volume really moves. This is the page to assert it on: the
    // pointer gesture above started the context for real, which is the only
    // state in which Chrome applies AudioParam automation.
    const master = await page.evaluate(async () => {
        const audio = window.raptorDyno.app.audio;
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const before = audio.input.gain.value;
        audio.setVolume(0.3);
        await wait(200);
        const quieter = audio.input.gain.value;
        audio.setMuted(true);
        await wait(200);
        const silent = audio.input.gain.value;
        audio.setMuted(false);
        audio.setVolume(1);
        await wait(200);
        return { before, quieter, silent, restored: audio.input.gain.value };
    });
    ok("bajar el volumen maestro mueve la ganancia de verdad",
        Math.abs(master.before - 1) < 0.01 && Math.abs(master.quieter - 0.3) < 0.02,
        JSON.stringify(master));
    ok("silenciar el mixer lo lleva a cero, y se recupera",
        master.silent < 0.01 && Math.abs(master.restored - 1) < 0.01, JSON.stringify(master));
    await page.close();
});

// --- El mixer: la pieza que faltaba en la capa de audio -------------------
//
// `Assets` ya cargaba un WAV y lo decodificaba. Reproducirlo eran doce líneas de
// Web Audio que cada juego escribía por su cuenta — y dos lo hacían, idénticas,
// en game/forestScene.js y assets/assetsDemo.js. Ninguna de las dos copias podía
// bajar el volumen, silenciar, parar un sonido ya empezado ni dejar de crear
// voces nuevas cuando ya había cien.
suite("mixer", async () => {
    const { page } = await open("assets.html", null, { expect: EXPECTED_404 });
    await page.waitForFunction(() => !!window.raptorAssets, { timeout: 15000 });

    // Building a Mixer must cost nothing: an AudioContext created before a user
    // gesture starts suspended and the browser complains about it.
    ok("un mixer recién construido no ha creado ningún contexto",
        await page.evaluate(() => {
            const Mixer = window.raptorAssets.Mixer;
            const mixer = new Mixer();
            const cold = mixer._context === null;
            mixer.dispose();
            return cold;
        }));

    const played = await page.evaluate(async () => {
        const app = window.raptorAssets.app;
        const buffer = app.assets.sound("moneda");
        const before = app.audio.playing;
        const voice = app.audio.play(buffer, { volume: 0.2 });
        const during = app.audio.playing;
        voice.stop();
        await new Promise((r) => setTimeout(r, 80));   // onended has to land
        return {
            gotVoice: !!voice, before, during, after: app.audio.playing,
            // One context for the page: the mixer's is the one Assets decoded into.
            shared: app.assets.audioContext === app.audio.context,
            duration: buffer.duration,
        };
    });
    ok("reproducir un buffer devuelve una voz y la cuenta",
        played.gotVoice && played.before === 0 && played.during === 1, JSON.stringify(played));
    ok("pararla la quita de la cuenta", played.after === 0, JSON.stringify(played));
    ok("Assets decodifica en el contexto del mixer, no en uno propio",
        played.shared, JSON.stringify(played));

    // The public state, which is what a settings screen reads back.
    const state = await page.evaluate(() => {
        const audio = window.raptorAssets.app.audio;
        audio.setVolume(0.4);
        const afterVolume = audio.volume;
        audio.setVolume(5);                       // fuera de rango
        const clamped = audio.volume;
        audio.setMuted(true);
        const muted = audio.muted;
        audio.toggleMuted();
        const toggled = audio.muted;
        audio.setVolume(1);
        return { afterVolume, clamped, muted, toggled };
    });
    ok("el volumen y el silencio se leen de vuelta",
        state.afterVolume === 0.4 && state.clamped === 1 && state.muted === true && state.toggled === false,
        JSON.stringify(state));
    // El nodo maestro se comprueba en la suite `audio`, sobre dyno.html: allí el
    // contexto lo arranca un gesto de puntero real, y solo entonces Chrome
    // aplica la automatización de un AudioParam. Reanudado por código y sin
    // gesto —como aquí— el contexto dice "running" pero no produce, así que una
    // rampa no llega a ningún sitio. Tampoco se oiría nada, así que da igual
    // para el juego; lo que no vale es afirmarlo desde esta página.

    // A gun firing every frame must not pile up voices forever.
    const capped = await page.evaluate(async () => {
        const app = window.raptorAssets.app;
        const buffer = app.assets.sound("moneda");
        app.audio.maxVoices = 5;
        for (let i = 0; i < 40; i++) app.audio.play(buffer, { volume: 0.001 });
        const peak = app.audio.playing;
        app.audio.stopAll();
        await new Promise((r) => setTimeout(r, 100));
        app.audio.maxVoices = 24;
        return { peak, afterStopAll: app.audio.playing };
    });
    ok("el número de voces tiene tope", capped.peak <= 5, JSON.stringify(capped));
    ok("stopAll las calla todas", capped.afterStopAll === 0, JSON.stringify(capped));

    // Nothing to play is not an error: a game whose sound failed to load should
    // fall silent, not throw three frames later.
    ok("sin buffer devuelve null en vez de reventar",
        await page.evaluate(() => window.raptorAssets.app.audio.play(null) === null));

    // And the demo's own button now goes through it.
    ok("el botón de la demo suena por el mixer",
        await page.evaluate(() => window.raptorAssets.playCoin() === true));

    // --- Sonido situado ---
    //
    // Esto se mide sobre un OfflineAudioContext y no de oído: el mezclador
    // acepta un contexto en el constructor, así que se renderiza a un búfer y
    // se cuenta la energía de cada canal. La cifra es exacta y no depende de
    // la velocidad de nada.
    //
    // Lo que hay que comprobar no es «¿panoramiza?» sino si la DERECHA DEL
    // JUEGO es la misma derecha que Web Audio deduce. Web Audio no acepta un
    // vector derecha: lo calcula como forward × up. El jugador tiene su propio
    // `right`, escrito a mano con sus signos. Si los dos no coinciden, el
    // juego suena con la izquierda y la derecha cambiadas — y eso, razonado
    // sobre el papel, yo lo había dado por bueno en los dos sentidos.
    const oido = await page.evaluate(async () => {
        const Mixer = window.raptorAssets.Mixer;
        const SR = 44100;
        const mide = async (donde, yaw) => {
            const ctx = new OfflineAudioContext(2, SR, SR);
            const mix = new Mixer({ context: ctx });
            // Ruido y no un tono: el HRTF filtra por frecuencia, y un tono puro
            // puede caer justo en una muesca y mentir en los dos sentidos.
            const n = Math.floor(SR * 0.2);
            const buf = ctx.createBuffer(1, n, SR);
            const d = buf.getChannelData(0);
            let semilla = 12345;
            for (let i = 0; i < n; i++) {
                semilla = (semilla * 1664525 + 1013904223) >>> 0;
                d[i] = ((semilla / 4294967296) * 2 - 1) * (1 - i / n);
            }
            const rad = (yaw * Math.PI) / 180;
            mix.listener({
                position: { x: 0, y: 1.6, z: 0 },
                forward: { x: Math.sin(rad), y: 0, z: Math.cos(rad) },
                up: { x: 0, y: 1, z: 0 },
            });
            mix.play(buf, { position: donde, volume: 1, refDistance: 1 });
            const out = await ctx.startRendering();
            const rms = (ch) => {
                const a = out.getChannelData(ch);
                let acc = 0;
                for (let i = 0; i < a.length; i++) acc += a[i] * a[i];
                return Math.sqrt(acc / a.length);
            };
            return rms(1) / Math.max(1e-9, rms(0));     // derecho sobre izquierdo
        };

        // La derecha del jugador a yaw 0, tal como la escribe su propio
        // getter: cross(forward, up) = (-cos yaw, 0, sin yaw) = (-1, 0, 0).
        const derecha = { x: -1, y: 1.6, z: 0 };
        const izquierda = { x: 1, y: 1.6, z: 0 };
        const delante = { x: 0, y: 1.6, z: 3 };
        return {
            aLaDerecha: await mide(derecha, 0),
            aLaIzquierda: await mide(izquierda, 0),
            delante: await mide(delante, 0),
            // Lo mismo de delante, pero girando la cabeza 90°: tiene que
            // pasarse a un lado. Si el oyente no se orientara, esto daría 1.
            girando: await mide(delante, 90),
        };
    });
    ok("una voz con posición se oye del lado que le toca, y del del juego",
        oido.aLaDerecha > 2.5 && oido.aLaIzquierda < 0.4
        && Math.abs(oido.delante - 1) < 0.05 && oido.girando > 2.5,
        `a la derecha del jugador el canal derecho lleva ${oido.aLaDerecha.toFixed(2)} veces `
        + `la energía del izquierdo, a su izquierda ${oido.aLaIzquierda.toFixed(2)}, `
        + `justo delante ${oido.delante.toFixed(2)} — y lo de delante se pasa a la derecha `
        + `(${oido.girando.toFixed(2)}) con sólo girar la cabeza 90°`);

    // Y sin posición nada cambia: quince páginas siguen pidiendo sonidos sin
    // sitio y tienen que seguir sonando en el centro.
    const centrado = await page.evaluate(async () => {
        const Mixer = window.raptorAssets.Mixer;
        const SR = 44100;
        const ctx = new OfflineAudioContext(2, SR, SR);
        const mix = new Mixer({ context: ctx });
        const n = Math.floor(SR * 0.2);
        const buf = ctx.createBuffer(1, n, SR);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.sin(i * 0.05) * (1 - i / n);
        // Un oyente mirando a cualquier lado: a una voz sin posición le da igual.
        mix.listener({ position: { x: 9, y: 1, z: -4 }, forward: { x: 1, y: 0, z: 0 } });
        mix.play(buf, { volume: 0.5 });
        const out = await ctx.startRendering();
        const rms = (ch) => {
            const a = out.getChannelData(ch);
            let acc = 0;
            for (let i = 0; i < a.length; i++) acc += a[i] * a[i];
            return Math.sqrt(acc / a.length);
        };
        return { L: rms(0), R: rms(1) };
    });
    ok("y una voz sin posición sigue sonando en el centro, como siempre",
        centrado.L > 1e-4 && Math.abs(centrado.R - centrado.L) < 1e-6,
        `los dos canales iguales a ${centrado.L.toFixed(4)}`);

    await page.close();
});

suite("fullscreen", async () => {
    const { page } = await open("dyno.html");
    await page.evaluate(() => window.raptorDyno.app.toggleFullscreen());
    await page.waitForTimeout(300);
    ok("entra en pantalla completa sobre #app",
        (await page.evaluate(() => document.fullscreenElement?.id)) === "app");
    await page.evaluate(() => window.raptorDyno.app.toggleFullscreen());
    await page.waitForTimeout(300);
    ok("y sale", (await page.evaluate(() => document.fullscreenElement)) === null);
    await page.close();
});

// --- The demos still do what they say ------------------------------------

suite("demos", async () => {
    {
        const { page, errors } = await open("tanks.html");
        const shot = await page.evaluate(async () => {
            window.raptorTanks.setAngle(0);
            window.raptorTanks.setAmmo(window.raptorTanks.PROJECTILES.AP);
            window.raptorTanks.fire();
            await new Promise((r) => setTimeout(r, 900));
            return window.raptorTanks.last;
        });
        ok("tanks: un disparo AP de frente se resuelve", !!shot?.result, JSON.stringify(shot?.result));
        await page.keyboard.down("ArrowRight");
        await page.waitForTimeout(500);
        await page.keyboard.up("ArrowRight");
        const turned = await page.evaluate(() => window.raptorTanks.game.entities.find((e) => e.rotation)?.rotation ?? 0);
        ok("tanks: mantener la flecha gira el casco", turned > 5, `${turned.toFixed(1)}°`);
        ok("tanks: sin errores", errors.length === 0, errors.join(" | "));
        await page.close();
    }
    {
        const { page, errors } = await open("drive.html");
        const before = await page.evaluate(() => window.raptorDrive.tank.turret.rotation);
        await page.keyboard.down("q");
        await page.waitForTimeout(600);
        await page.keyboard.up("q");
        const after = await page.evaluate(() => window.raptorDrive.tank.turret.rotation);
        ok("drive: mantener Q gira la torreta", Math.abs(after - before) > 3, `${before.toFixed(1)}° → ${after.toFixed(1)}°`);
        const battle = await page.evaluate(() => ({
            enemies: window.raptorDrive.enemies.length,
            allies: window.raptorDrive.allies.length,
            over: window.raptorDrive.over,
        }));
        ok("drive: la batalla arranca con los dos bandos",
            battle.enemies > 0 && battle.allies > 0 && !battle.over, JSON.stringify(battle));
        ok("drive: sin errores", errors.length === 0, errors.join(" | "));
        await page.close();
    }
    {
        const { page, errors } = await open("editor.html");
        const fell = await page.evaluate(async () => {
            const buttons = [...document.querySelectorAll("#panel button")];
            buttons.find((b) => b.textContent === "Rectángulo").click();
            document.querySelector("#panel input[type=checkbox]").click();
            const shape = window.raptorEditor.game.entities.at(-1);
            const y0 = shape.position.y;
            buttons.find((b) => b.textContent.includes("Play")).click();
            await new Promise((r) => setTimeout(r, 700));
            return { y0, y1: shape.position.y };
        });
        ok("editor: con gravedad, un cuerpo nuevo cae", fell.y1 < fell.y0 - 0.1, JSON.stringify(fell));
        ok("editor: sin errores", errors.length === 0, errors.join(" | "));
        await page.close();
    }
});


// --- Textures, atlas frames, animation and draw order --------------------

suite("sprites", async () => {
    const { page, errors } = await open("sprites.html");

    const sheet = await page.evaluate(() => ({
        width: window.raptorSprites.texture.width,
        height: window.raptorSprites.texture.height,
        ready: window.raptorSprites.texture.ready,
        columns: window.raptorSprites.sheet.columns,
        rows: window.raptorSprites.sheet.rows,
        count: window.raptorSprites.sheet.count,
    }));
    ok("la textura procedural se sube", sheet.ready && sheet.width === 192 && sheet.height === 96, JSON.stringify(sheet));
    ok("la hoja se corta en 6×3", sheet.columns === 6 && sheet.rows === 3 && sheet.count === 18, JSON.stringify(sheet));

    // The frame rectangle is in pixels; the UVs must be 0..1 and Y-flipped,
    // because a texture's first row is its bottom and a sheet's is its top.
    const uv = await page.evaluate(() => {
        const s = window.raptorSprites;
        const saved = s.player.frame;
        s.player.frame = s.sheet.frame(7);   // columna 1, fila 1
        const coords = s.player.getTextureCoords();
        s.player.frame = saved;
        return coords;
    });
    ok("UV en 0..1, con la Y invertida",
        Math.abs(uv[0] - 1 / 6) < 1e-6 && Math.abs(uv[4] - 1 / 3) < 1e-6
        && Math.abs(uv[1] - 2 / 3) < 1e-6 && Math.abs(uv[3] - 1 / 3) < 1e-6,
        JSON.stringify(uv.map((v) => +v.toFixed(4))));

    const order = await page.evaluate(() => {
        const list = window.raptorSprites.app.entities;
        const layers = list.map((e) => e.layer);
        return {
            sorted: layers.every((v, i) => i === 0 || layers[i - 1] <= v),
            player: list.indexOf(window.raptorSprites.player),
            canopy: list.indexOf(window.raptorSprites.canopies[0]),
            shadow: list.indexOf(window.raptorSprites.shadow),
        };
    });
    ok("las entidades se dibujan en orden de capa", order.sorted, JSON.stringify(order));
    ok("la copa va por encima y la sombra por debajo",
        order.canopy > order.player && order.shadow < order.player, JSON.stringify(order));

    // Re-layering after the fact has to re-sort, not wait for the next add().
    const relayered = await page.evaluate(async () => {
        const s = window.raptorSprites;
        s.player.setLayer(999);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const last = s.app.entities.at(-1) === s.player;
        s.player.setLayer(s.LAYER.ACTOR);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return last && s.app.entities.indexOf(s.player) < s.app.entities.indexOf(s.canopies[0]);
    });
    ok("setLayer() reordena en caliente", relayered);

    const idle = await page.evaluate(() => window.raptorSprites.state);
    ok("en reposo reproduce la animación de espera", idle.animation === "quieto", JSON.stringify(idle));

    await page.keyboard.down("d");
    await page.waitForTimeout(700);
    const walking = await page.evaluate(() => window.raptorSprites.state);
    await page.keyboard.up("d");
    ok("al moverse cambia a andar y avanza",
        walking.animation === "andar" && walking.x > idle.x + 0.5,
        `${idle.x.toFixed(2)} → ${walking.x.toFixed(2)}`);
    ok("mirando a la derecha no se voltea", walking.flipX === false);

    await page.keyboard.down("a");
    await page.waitForTimeout(400);
    ok("hacia la izquierda se voltea", (await page.evaluate(() => window.raptorSprites.state)).flipX === true);
    await page.keyboard.up("a");

    // The frames have to cycle: a still animation is the classic symptom of
    // calling play() every frame and resetting it forever.
    const cycled = await page.evaluate(async () => {
        const s = window.raptorSprites;
        const seen = new Set();
        s.app.keyboard.press("d");
        for (let i = 0; i < 60; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            seen.add(s.animator.current.index);
        }
        s.app.keyboard.release("d");
        return [...seen].sort();
    });
    ok("el ciclo de andar recorre sus 4 fotogramas", cycled.length === 4, JSON.stringify(cycled));

    await page.keyboard.press("2");
    await page.waitForTimeout(100);
    const tinted = await page.evaluate(() => window.raptorSprites.player.color);
    ok("el tinte multiplica el téxel", tinted.red === 1 && tinted.green < 0.5, JSON.stringify(tinted));
    await page.keyboard.press("4");
    await page.waitForTimeout(100);
    ok("el alfa del tinte desvanece", (await page.evaluate(() => window.raptorSprites.player.color.alpha)) < 0.5);
    await page.keyboard.press("1");

    await page.keyboard.press("l");
    await page.waitForTimeout(80);
    ok("L alterna NEAREST/LINEAR", await page.evaluate(() => window.raptorSprites.smooth));
    await page.keyboard.press("l");

    // Two shader programs in one scene is the thing that breaks quietly.
    const mixed = await page.evaluate(async () => {
        const s = window.raptorSprites;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return {
            shadow: s.shadow.program, player: s.player.program,
            glError: s.app.gl.getError(),
        };
    });
    ok("formas de color y sprites conviven sin error de GL",
        mixed.shadow === "color" && mixed.player === "texture" && mixed.glError === 0, JSON.stringify(mixed));

    ok("sprites: sin errores", errors.length === 0, errors.join(" | "));
    await page.close();
});


// --- Assets: manifest, progress, cache and the failure path --------------

suite("assets", async () => {
    const { page, errors } = await open("assets.html", null, { expect: EXPECTED_404 });

    const manifest = await page.evaluate(() => window.raptorAssets.manifest);
    const byKey = Object.fromEntries(manifest.map((e) => [e.key, e]));
    ok("se cargan las cuatro clases de asset",
        ["hoja", "nivel", "moneda", "creditos"].every((k) => byKey[k].status === "ready"),
        manifest.map((e) => `${e.key}:${e.status}`).join(" "));

    // A missing file has to be reported with its reason, and must not stop the
    // rest of the manifest — that is the whole difference between a loader and
    // a pile of awaits.
    ok("el asset roto queda en error, con motivo",
        byKey.retrato.status === "error" && !!byKey.retrato.error, JSON.stringify(byKey.retrato));

    const values = await page.evaluate(() => {
        const a = window.raptorAssets;
        return {
            texW: a.texture.width, texH: a.texture.height,
            level: a.level.nombre, rows: a.level.tiles.length, cols: a.level.tiles[0].length,
            coins: a.coins.length, declared: a.level.monedas.length,
            seconds: +a.app.assets.sound("moneda").duration.toFixed(3),
            entities: a.app.entities.length,
        };
    });
    ok("el PNG llega con su tamaño real", values.texW === 128 && values.texH === 32, JSON.stringify(values));
    ok("el AudioBuffer tiene la duración del WAV", Math.abs(values.seconds - 0.28) < 0.01, `${values.seconds}s`);
    ok("la escena se construye desde el JSON cargado",
        values.level === "Patio" && values.coins === values.declared
        && values.entities === values.rows * values.cols + values.coins + 1,
        `${values.rows}×${values.cols} + ${values.coins} + héroe = ${values.entities}`);

    ok("dos claves con la misma URL comparten una textura",
        await page.evaluate(() => {
            const a = window.raptorAssets.app.assets;
            return a.texture("hoja") === a.texture("hoja_alias");
        }));

    // Reading has to fail loudly, not hand back undefined for someone to trip
    // over three frames later.
    const guards = await page.evaluate(() => {
        const a = window.raptorAssets.app.assets;
        const out = {};
        const grab = (fn) => { try { fn(); return "no lanzó"; } catch (e) { return e.message; } };
        out.failed = grab(() => a.texture("retrato"));
        out.missing = grab(() => a.get("noexiste"));
        out.wrongKind = grab(() => a.json("hoja"));
        const fresh = new window.raptorAssets.Assets({ gl: window.raptorAssets.app.gl });
        fresh.texture("x", "a.png");
        out.pending = grab(() => fresh.texture("x"));
        return out;
    });
    ok("leer uno fallido relanza su error", guards.failed.includes("cargar"), guards.failed);
    ok("leer una clave inexistente avisa", guards.missing.includes("no hay ningún asset"), guards.missing);
    ok("leer con el tipo equivocado avisa", guards.wrongKind.includes("es texture, no json"), guards.wrongKind);
    ok("leer antes de load() señala el await que falta", guards.pending.includes("await"), guards.pending);

    const progress = await page.evaluate(async () => {
        const a = window.raptorAssets;
        const fresh = new a.Assets({ gl: a.app.gl });
        a.declare(fresh);
        const seen = [];
        await fresh.load({ tolerant: true, onProgress: (p) => seen.push({ ratio: +p.ratio.toFixed(3), loaded: p.loaded }) });
        fresh.dispose();
        return seen;
    });
    ok("onProgress avanza de uno en uno y acaba en 1",
        progress.length === 6 && progress.every((p, i) => i === 0 || p.loaded === progress[i - 1].loaded + 1)
        && progress.at(-1).ratio === 1,
        JSON.stringify(progress.map((p) => p.ratio)));

    const strict = await page.evaluate(async () => {
        const a = window.raptorAssets;
        const fresh = new a.Assets({ gl: a.app.gl });
        a.declare(fresh);
        try { await fresh.load(); return "no rechazó"; } catch (e) { return e.message; }
    });
    ok("sin tolerant, load() rechaza nombrando el asset",
        strict.includes("retrato") && strict.includes("fallaron"), strict.split("\n")[0]);

    ok("load() sin nada pendiente resuelve al instante",
        await page.evaluate(async () => {
            const fresh = new window.raptorAssets.Assets({});
            const t = Date.now();
            await fresh.load();
            return Date.now() - t < 50;
        }));

    ok("put() registra algo generado y se lee igual",
        await page.evaluate(() => {
            const fresh = new window.raptorAssets.Assets({});
            fresh.put("a-mano", { hola: 1 });
            return fresh.has("a-mano") && fresh.get("a-mano").hola === 1;
        }));

    ok("la pantalla de carga se retira al terminar",
        (await page.evaluate(() => document.querySelectorAll(".loading").length)) === 0);

    await page.locator("#panel button", { hasText: "Recargar" }).click();
    await page.waitForTimeout(900);
    const reloaded = await page.evaluate(() => ({
        rows: document.querySelectorAll(".arow").length,
        ready: document.querySelectorAll(".arow.ready").length,
        error: document.querySelectorAll(".arow.error").length,
        width: document.querySelector(".prog > i").style.width,
    }));
    ok("recargar repinta la tabla y llega al 100%",
        reloaded.rows === 6 && reloaded.ready === 5 && reloaded.error === 1 && reloaded.width === "100%",
        JSON.stringify(reloaded));

    // Decoding happened without a gesture; only playing needed one.
    await page.locator("#panel button", { hasText: "Sonar" }).click();
    ok("el sonido decodificado suena", await page.evaluate(() => window.raptorAssets.playCoin()));

    ok("assets: sin errores inesperados", errors.length === 0, errors.join(" | "));
    await page.close();
});


// --- Scenes, through the game that uses them -----------------------------

suite("escenas", async () => {
    const { page, errors } = await open("bosque.html");
    await page.waitForFunction(() => window.raptorBosque && window.raptorBosque.scene === "menu", { timeout: 15000 });

    // The menu has to appear *before* the game's assets exist — that is the
    // whole reason a scene declares its own manifest instead of the page doing
    // it all up front.
    const menu = await page.evaluate(() => ({
        scene: window.raptorBosque.scene,
        title: document.querySelector(".menu h1")?.textContent,
        entities: window.raptorBosque.app.entities.length,
        assetsLoaded: window.raptorBosque.app.assets.has("bosque"),
    }));
    ok("arranca en el menú", menu.scene === "menu" && menu.title === "El Bosque", JSON.stringify(menu));
    ok("el menú se dibuja sin esperar a ningún asset",
        menu.entities > 10 && menu.assetsLoaded === false, JSON.stringify(menu));

    await page.evaluate(() => window.raptorBosque.go("juego", { acorns: 6, seconds: 60 }));
    await page.waitForFunction(() => window.raptorBosque.scene === "juego" && window.raptorBosque.state, { timeout: 15000 });

    const game = await page.evaluate(() => ({
        entities: window.raptorBosque.app.entities.length,
        acorns: window.raptorBosque.game.acorns.length,
        canopies: window.raptorBosque.game.canopies.length,
        assets: window.raptorBosque.app.assets.has("bosque") && window.raptorBosque.app.assets.has("bellota"),
        menuGone: !document.querySelector(".menu"),
        hud: !!document.querySelector(".hud"),
    }));
    ok("entrar al juego carga sus assets", game.assets, JSON.stringify(game));
    ok("el bosque se construye", game.entities > 800 && game.canopies > 20 && game.acorns === 6,
        `${game.entities} entidades, ${game.canopies} copas, ${game.acorns} bellotas`);
    ok("el menú se desmonta al salir", game.menuGone && game.hud);

    // Movement, animation and the flip.
    const start = await page.evaluate(() => ({ ...window.raptorBosque.state }));
    await page.keyboard.down("d");
    await page.waitForTimeout(500);
    const moving = await page.evaluate(() => ({ ...window.raptorBosque.state }));
    await page.keyboard.up("d");
    ok("el personaje camina y anima",
        moving.x > start.x + 0.4 && moving.animation === "andar",
        `${start.x.toFixed(2)} → ${moving.x.toFixed(2)}`);
    await page.waitForTimeout(300);
    ok("parado vuelve a la animación de espera",
        (await page.evaluate(() => window.raptorBosque.state.animation)) === "quieto");

    // Collision: held against the map for hundreds of frames, it must stop
    // inside, and pressing a second direction must still slide along the wall.
    const walls = await page.evaluate(async () => {
        const g = window.raptorBosque.game;
        const kb = window.raptorBosque.app.keyboard;
        g.position.x = 0; g.position.y = 0;
        kb.press("w");
        for (let i = 0; i < 300; i++) await new Promise((r) => requestAnimationFrame(r));
        const stuck = { ...g.position };
        kb.press("d");
        for (let i = 0; i < 60; i++) await new Promise((r) => requestAnimationFrame(r));
        kb.release("w"); kb.release("d");
        return { stuck, slid: { ...g.position } };
    });
    ok("los árboles frenan al jugador dentro del mapa",
        Math.abs(walls.stuck.x) < 17 && Math.abs(walls.stuck.y) < 13, JSON.stringify(walls.stuck));
    ok("se desliza a lo largo del obstáculo en vez de clavarse",
        walls.slid.x > walls.stuck.x + 0.2, JSON.stringify(walls));

    const pick = await page.evaluate(async () => {
        const g = window.raptorBosque.game;
        const acorn = g.acorns.find((a) => !a.taken);
        g.position.x = acorn.x; g.position.y = acorn.y;
        const before = g.collected;
        for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(r));
        return { before, after: g.collected, hud: document.querySelector(".hud .chip span:last-child").textContent };
    });
    ok("recoger una bellota suma y se ve en el HUD",
        pick.after === pick.before + 1 && pick.hud.startsWith("1"), JSON.stringify(pick));

    await page.keyboard.press("p");
    await page.waitForTimeout(120);
    const paused = await page.evaluate(async () => {
        const g = window.raptorBosque.game;
        const t0 = g.timeLeft, x0 = g.position.x;
        window.raptorBosque.app.keyboard.press("d");
        for (let i = 0; i < 30; i++) await new Promise((r) => requestAnimationFrame(r));
        window.raptorBosque.app.keyboard.release("d");
        return { clock: Math.abs(g.timeLeft - t0) < 0.001, still: Math.abs(g.position.x - x0) < 0.001 };
    });
    ok("la pausa congela el reloj y el movimiento", paused.clock && paused.still, JSON.stringify(paused));
    await page.keyboard.press("p");

    // Winning goes to the end scene, and the forest tears itself down.
    await page.evaluate(async () => {
        const g = window.raptorBosque.game;
        for (const acorn of g.acorns.filter((a) => !a.taken)) {
            g.position.x = acorn.x; g.position.y = acorn.y;
            await new Promise((r) => requestAnimationFrame(r));
            await new Promise((r) => requestAnimationFrame(r));
        }
    });
    await page.waitForFunction(() => window.raptorBosque.scene === "fin", { timeout: 6000 });
    const end = await page.evaluate(() => ({
        won: document.querySelector(".end .verdict")?.classList.contains("won"),
        hudGone: !document.querySelector(".hud"),
        entities: window.raptorBosque.app.entities.length,
        record: window.raptorBosque.scenes.get("fin").result.record,
    }));
    ok("juntarlas todas lleva a la escena final", end.won === true);
    ok("el bosque se desmonta al salir", end.hudGone && end.entities < 20, `${end.entities} entidades`);
    ok("la primera victoria marca récord", end.record === true);

    // Losing.
    await page.evaluate(() => window.raptorBosque.go("juego", { acorns: 6, seconds: 60 }));
    await page.waitForFunction(() => window.raptorBosque.scene === "juego" && window.raptorBosque.state);
    await page.evaluate(() => { window.raptorBosque.game.timeLeft = 0.05; });
    await page.waitForFunction(() => window.raptorBosque.scene === "fin", { timeout: 6000 });
    ok("quedarse sin tiempo lleva a derrota",
        await page.evaluate(() => document.querySelector(".end .verdict").classList.contains("lost")));

    // The point of all the bookkeeping: leaving a scene has to undo everything
    // it registered, or three round trips would triple the entity list.
    const leaks = await page.evaluate(async () => {
        const app = window.raptorBosque.app;
        const counts = [];
        for (let i = 0; i < 3; i++) {
            await window.raptorBosque.go("menu");
            await window.raptorBosque.go("juego", { acorns: 6, seconds: 60 });
            counts.push([
                app.entities.length,
                app.engine.updaters.length,
                document.querySelectorAll("#stage .pad").length,
                document.querySelectorAll("#stage .hud, #stage .menu, #stage .end").length,
            ].join("/"));
        }
        return counts;
    });
    // entidades/updaters/pads/overlays — si alguno crece, una escena no se
    // está desmontando del todo.
    ok("tres idas y vueltas no acumulan entidades, updaters ni nodos",
        leaks.every((c) => c === leaks[0]), leaks.join("  "));

    ok("bosque: sin errores", errors.length === 0, errors.join(" | "));
    await page.close();
});


// --- Optimizaciones: que sigan siendo correctas, no solo rápidas -----------

suite("rendimiento", async () => {
    const { page } = await open("bosque.html");
    await page.waitForFunction(() => window.raptorBosque?.scene === "menu", { timeout: 15000 });
    await page.evaluate(() => window.raptorBosque.go("juego", { acorns: 10, seconds: 600 }));
    await page.waitForFunction(() => window.raptorBosque.state, { timeout: 15000 });
    await page.waitForTimeout(400);

    // The projection matrix is shared per canvas and rebuilt only when the
    // aspect changes. Building one per shape per frame was most of the CPU cost
    // of a draw pass.
    ok("la proyección se comparte por canvas",
        await page.evaluate(() => {
            const c = window.raptorBosque.app.canvas;
            return window.Raptor === undefined
                ? projectionFor(c) === projectionFor(c)   // bundle plano
                : window.Raptor.projectionFor(c) === window.Raptor.projectionFor(c);
        }));

    // The one that matters: culling must never hide something that would have
    // been on screen. Ground truth comes from pushing every vertex through the
    // real matrices, not from a second copy of the cull maths.
    const cull = await page.evaluate(async () => {
        const app = window.raptorBosque.app;
        const g = window.raptorBosque.game;
        const { mat4, vec4 } = glMatrix;
        const results = [];

        for (const [px, py] of [[0, 0], [-14, 10], [14, -10], [0, 11], [-15, 0]]) {
            g.paused = false;
            g.position.x = px; g.position.y = py;
            for (let i = 0; i < 30; i++) await new Promise((r) => requestAnimationFrame(r));
            g.paused = true;

            const cam = app.camera;
            const canvas = app.canvas;
            const aspect = (canvas.clientWidth || canvas.width) / (canvas.clientHeight || canvas.height);
            const proj = mat4.create();
            mat4.perspective(proj, (45 * Math.PI) / 180, aspect, 0.1, 100);
            const { halfW, halfH } = cam.viewExtents(canvas);
            const bounds = { minX: cam.x - halfW, maxX: cam.x + halfW, minY: cam.y - halfH, maxY: cam.y + halfH };

            let onScreen = 0, hidden = 0, drawn = 0;
            for (const e of app.entities) {
                if (!e.getVertices) continue;
                const verts = e.getVertices();
                const mv = mat4.create();
                mat4.translate(mv, mv, [(e.position.x - cam.x) * cam.zoom, (e.position.y - cam.y) * cam.zoom, e.depth]);
                mat4.rotate(mv, mv, (e.rotation * Math.PI) / 180, [0, 0, 1]);
                mat4.scale(mv, mv, [e.scale.x * cam.zoom, e.scale.y * cam.zoom, 1]);
                mat4.multiply(mv, proj, mv);

                let visible = false;
                for (let i = 0; i < verts.length && !visible; i += 2) {
                    const p = vec4.transformMat4(vec4.create(), vec4.fromValues(verts[i], verts[i + 1], 0, 1), mv);
                    if (p[3] <= 0) continue;
                    const nx = p[0] / p[3], ny = p[1] / p[3];
                    if (nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1) visible = true;
                }
                const kept = app.engine.isVisible(e, bounds);
                if (visible) onScreen++;
                if (kept) drawn++;
                if (visible && !kept) hidden++;
            }
            results.push({ at: `${px},${py}`, onScreen, drawn, hidden, total: app.entities.length });
        }
        g.paused = false;
        return results;
    });

    ok("el culling no esconde nada que estuviera en pantalla",
        cull.every((r) => r.hidden === 0), JSON.stringify(cull.map((r) => `${r.at}:${r.hidden}`)));
    ok("y descarta la gran mayoría del mapa",
        cull.every((r) => r.drawn < r.total * 0.15),
        cull.map((r) => `${r.drawn}/${r.total}`).join(" "));

    await page.close();
});

// --- La aleatoriedad tiene que ser reproducible ---------------------------

suite("random", async () => {
    const { page } = await open("bosque.html");
    await page.waitForFunction(() => window.raptorBosque, { timeout: 15000 });

    // A level that cannot be reproduced cannot be tested or shared. The exact
    // sequence matters too: it is the one every map in the repo was built with.
    const seq = await page.evaluate(() => {
        const first = createRandom(20260806);
        const second = createRandom(20260806);
        const a = [], b = [];
        for (let i = 0; i < 5; i++) { a.push(first()); b.push(second()); }
        return { a, b, different: createRandom(1)() !== createRandom(2)() };
    });
    ok("la misma semilla da la misma secuencia",
        seq.a.every((v, i) => v === seq.b[i]), seq.a.map((v) => v.toFixed(4)).join(","));
    ok("semillas distintas divergen", seq.different);
    ok("todo cae en [0, 1)", seq.a.every((v) => v >= 0 && v < 1));

    const ints = await page.evaluate(() => {
        const r = createRandom(7);
        const seen = new Set();
        for (let i = 0; i < 400; i++) seen.add(randomInt(r, 1, 6));
        return [...seen].sort();
    });
    // Inclusive at both ends: "entre 1 y 6" has to be able to give a 6.
    ok("randomInt incluye los dos extremos",
        ints.length === 6 && ints[0] === 1 && ints[5] === 6, JSON.stringify(ints));

    // Two runs of the generator must build the identical forest.
    const same = await page.evaluate(() => {
        const a = generateForest(123), b = generateForest(123), c = generateForest(124);
        const flat = (g) => g.map((row) => row.join("")).join("");
        return { equal: flat(a) === flat(b), differs: flat(a) !== flat(c) };
    });
    ok("el mapa es reproducible desde su semilla", same.equal && same.differs, JSON.stringify(same));
    await page.close();
});

// --- Assets abierto a extensión, cerrado a modificación -------------------

suite("extensible", async () => {
    const { page } = await open("assets.html", null, { expect: EXPECTED_404 });

    // A new kind must be an addition, not an edit: registering one gives it a
    // declaring method and a loading path without touching the class.
    const custom = await page.evaluate(async () => {
        const Assets = window.raptorAssets.Assets;
        Assets.register("mayusculas", async (entry) => {
            const response = await fetch(entry.url);
            return (await response.text()).toUpperCase();
        });
        const assets = new Assets({});
        assets.mayusculas("saludo", "data:text/plain,hola%20bosque");
        await assets.load();
        return { value: assets.mayusculas("saludo"), kind: assets.manifest[0].kind };
    });
    ok("un tipo nuevo se registra sin tocar la clase",
        custom.value === "HOLA BOSQUE" && custom.kind === "mayusculas", JSON.stringify(custom));
    await page.close();
});


// --- 3D: el núcleo y las ocho páginas ------------------------------------

suite("3d", async () => {
    const pages = [
        ["shapes3d.html", "raptorShapes3D"], ["editor3d.html", "raptorEditor3D"],
        ["tanks3d.html", "raptorTanks3D"], ["dyno3d.html", "raptorDyno3D"],
        ["sprites3d.html", "raptorSprites3D"], ["assets3d.html", "raptorAssets3D"],
        ["drive3d.html", "raptorDrive3D"], ["bosque3d.html", "raptorBosque3D"],
    ];
    for (const [file, handle] of pages) {
        const { page, errors } = await open(file, null, { expect: EXPECTED_404 });
        if (file === "bosque3d.html") {
            await page.waitForFunction(() => window.raptorBosque3D?.scene === "menu", { timeout: 15000 });
        }
        const shape = await page.evaluate((h) => {
            const api = window[h];
            const app = api?.app || api?.scenes?.app;
            const gl = app?.gl;
            return {
                handle: !!api,
                // The two bits of state that separate 3D from 2D. Without depth
                // testing a near face does not hide a far one; without backface
                // culling you see the inside of every solid.
                depth: gl ? gl.isEnabled(gl.DEPTH_TEST) : false,
                cull: gl ? gl.isEnabled(gl.CULL_FACE) : false,
                glError: gl ? gl.getError() : -1,
                meshes: app ? app.entities.length : 0,
            };
        }, handle);
        ok(`${file} carga sin errores`, errors.length === 0, errors.join(" | "));
        ok(`${file} está en modo 3D`, shape.handle && shape.depth && shape.cull, JSON.stringify(shape));
        ok(`${file} dibuja sin error de GL`, shape.glError === 0 && shape.meshes > 0, JSON.stringify(shape));
        await page.close();
    }
});

suite("geometria", async () => {
    const { page } = await open("shapes3d.html");
    await page.waitForFunction(() => !!window.raptorShapes3D, { timeout: 15000 });

    // A box's corners cannot be shared: each belongs to three faces pointing
    // three different ways, and a vertex carries one normal.
    const box = await page.evaluate(() => {
        const g = boxGeometry({ width: 2, height: 2, depth: 2 });
        const normals = new Set();
        for (let i = 0; i < g.normals.length; i += 3) normals.add(g.normals.slice(i, i + 3).join(","));
        return { vertices: g.positions.length / 3, triangles: g.indices.length / 3, distinctNormals: normals.size };
    });
    ok("un cubo tiene 24 vértices y 12 triángulos",
        box.vertices === 24 && box.triangles === 12, JSON.stringify(box));
    ok("y seis normales distintas, una por cara", box.distinctNormals === 6, String(box.distinctNormals));

    // On a unit sphere the normal is the position, so every normal is unit length.
    const sphere = await page.evaluate(() => {
        const g = sphereGeometry({ radius: 3, segments: 16, rings: 12 });
        let worst = 0;
        for (let i = 0; i < g.normals.length; i += 3) {
            const length = Math.hypot(g.normals[i], g.normals[i + 1], g.normals[i + 2]);
            worst = Math.max(worst, Math.abs(length - 1));
        }
        return { worst, hasUvs: g.uvs.length / 2 === g.positions.length / 3 };
    });
    ok("las normales de la esfera son unitarias", sphere.worst < 1e-6, `error máx ${sphere.worst.toExponential(1)}`);
    ok("y trae una UV por vértice", sphere.hasUvs);

    // Every index has to point at a vertex that exists — an off-by-one here
    // draws garbage or nothing, with no error from WebGL.
    const bounds = await page.evaluate(() => {
        const builders = [
            ["cubo", boxGeometry({})], ["esfera", sphereGeometry({})],
            ["cilindro", cylinderGeometry({})], ["cono", coneGeometry({})],
            ["plano", planeGeometry({ segmentsX: 3, segmentsZ: 3 })], ["toro", torusGeometry({})],
            ["prisma", prismGeometry({ points: [{ x: 0, z: -1 }, { x: 1, z: 1 }, { x: -1, z: 1 }], height: 1 })],
        ];
        return builders.map(([name, g]) => ({
            name,
            ok: g.indices.every((i) => i >= 0 && i < g.positions.length / 3)
                && g.normals.length === g.positions.length
                && g.indices.length % 3 === 0,
        }));
    });
    ok("todos los constructores dan índices y normales coherentes",
        bounds.every((b) => b.ok), bounds.filter((b) => !b.ok).map((b) => b.name).join(",") || "los siete");

    // The cap-winding bug: with it, looking down at a cylinder you saw straight
    // through the missing top. Both caps must face outwards.
    const caps = await page.evaluate(() => {
        const g = cylinderGeometry({ radiusTop: 1, radiusBottom: 1, height: 2, segments: 8 });
        const area = (sign) => {
            let signedArea = 0;
            for (let t = 0; t < g.indices.length; t += 3) {
                const p = [0, 1, 2].map((k) => {
                    const i = g.indices[t + k] * 3;
                    return { x: g.positions[i], y: g.positions[i + 1], z: g.positions[i + 2] };
                });
                // Only the triangles lying on this cap.
                if (!p.every((v) => Math.abs(v.y - sign) < 1e-6)) continue;
                signedArea += (p[1].x - p[0].x) * (p[2].z - p[0].z) - (p[2].x - p[0].x) * (p[1].z - p[0].z);
            }
            return signedArea;
        };
        return { top: area(1), bottom: area(-1) };
    });
    // Seen from above, an outward-facing top cap winds the opposite way to an
    // outward-facing bottom one — so their signed areas must have opposite signs.
    ok("las dos tapas del cilindro miran hacia fuera",
        caps.top !== 0 && caps.bottom !== 0 && Math.sign(caps.top) !== Math.sign(caps.bottom),
        JSON.stringify(caps));

    await page.close();
});

suite("camara3d", async () => {
    const { page } = await open("shapes3d.html");
    await page.waitForFunction(() => !!window.raptorShapes3D, { timeout: 15000 });

    const orbit = await page.evaluate(() => {
        const camera = window.raptorShapes3D.camera;
        camera.orbit({ yaw: 0, pitch: 0, distance: 10, target: { x: 0, y: 0, z: 0 } });
        const front = { ...camera.position };
        camera.orbit({ yaw: 90 });
        const side = { ...camera.position };
        camera.orbit({ pitch: 400 });     // debe recortarse
        return { front, side, clampedPitch: camera.pitch };
    });
    ok("orbitar coloca la cámara en la esfera",
        Math.abs(orbit.front.z - 10) < 1e-6 && Math.abs(orbit.side.x - 10) < 1e-6,
        JSON.stringify(orbit));
    // At exactly 90° the view direction is parallel to `up` and the matrix
    // collapses, so the pitch is clamped just short of it.
    ok("el cabeceo se recorta antes de la vertical", orbit.clampedPitch === 89, String(orbit.clampedPitch));

    const projected = await page.evaluate(() => {
        const s = window.raptorShapes3D;
        s.camera.orbit({ yaw: 0, pitch: 0, distance: 10, target: { x: 0, y: 0, z: 0 } });
        const centre = s.camera.project({ x: 0, y: 0, z: 0 }, s.app.canvas);
        const behind = s.camera.project({ x: 0, y: 0, z: 30 }, s.app.canvas);
        const right = s.camera.project({ x: 3, y: 0, z: 0 }, s.app.canvas);
        return {
            centreX: centre.x, centreY: centre.y,
            width: s.app.canvas.clientWidth, height: s.app.canvas.clientHeight,
            behind, rightOfCentre: right.x > centre.x,
        };
    });
    ok("el origen se proyecta al centro del canvas",
        Math.abs(projected.centreX - projected.width / 2) < 1
        && Math.abs(projected.centreY - projected.height / 2) < 1,
        JSON.stringify(projected));
    ok("un punto a la derecha cae a la derecha", projected.rightOfCentre);
    ok("lo que queda detrás de la cámara no se proyecta", projected.behind === null);

    // Turning the light off swaps the shader program: same geometry, no volume.
    await page.evaluate(() => window.raptorShapes3D.setLit(false));
    ok("apagar la luz cambia de programa",
        (await page.evaluate(() => window.raptorShapes3D.meshes[0].program)) === "flat3d");
    await page.evaluate(() => window.raptorShapes3D.setLit(true));
    ok("y volver a encenderla lo devuelve",
        (await page.evaluate(() => window.raptorShapes3D.meshes[0].program)) === "lit3d");
    await page.close();
});

// --- Las dos cámaras hablan el mismo idioma -------------------------------
//
// `Camera` y `Camera3D` responden las dos mismas preguntas —«dónde cae esto en
// pantalla» y «qué hay bajo este píxel»— con los mismos nombres y los mismos
// argumentos. Los píxeles que entran son de cliente (lo que da un evento de
// puntero) y los que salen son del canvas (lo que necesita un overlay en CSS).
// Esto no es una preferencia de estilo: el canvas está desplazado dentro de la
// página, así que una implementación que no reste el rect se equivoca por el
// margen entero, y es un fallo que solo se nota apuntando.
suite("camaras", async () => {
    for (const [file, handle, kind] of [["drive.html", "raptorDrive", "2D"], ["drive3d.html", "raptorDrive3D", "3D"]]) {
        const { page } = await open(file);
        await page.waitForFunction((h) => !!window[h], handle, { timeout: 15000 });

        const shape = await page.evaluate((h) => {
            const camera = window[h].camera;
            return ["project", "screenToWorld"].every((m) => typeof camera[m] === "function");
        }, handle);
        ok(`${kind}: la cámara tiene project y screenToWorld`, shape);

        const trip = await page.evaluate((h) => {
            const api = window[h];
            const app = api.app || api.game;
            const canvas = app.canvas;
            const camera = api.camera;
            const rect = canvas.getBoundingClientRect();
            const flat = typeof camera.zoom === "number";     // the 2D one

            // A world point a little off centre, projected and then read back
            // from the pixel it landed on. Everything in one synchronous block,
            // so no frame moves the camera in between.
            const point = flat
                ? { x: camera.x + 1.2, y: camera.y - 0.7 }
                : { x: camera.target.x + 1.5, y: 0, z: camera.target.z + 0.8 };
            const pixels = camera.project(point, canvas);
            // project() gives canvas pixels; screenToWorld() wants client ones.
            const back = camera.screenToWorld(pixels.x + rect.left, pixels.y + rect.top, canvas);

            // And the centre of the canvas, in client pixels, must land where
            // the camera is aimed.
            const centre = camera.screenToWorld(
                rect.left + rect.width / 2, rect.top + rect.height / 2, canvas);

            // In 3D the centre pixel does not land *on* the target: a chase
            // camera looks a little above the ground, so the middle ray carries
            // on past it and meets the floor further away. What must hold is
            // that it lands along the direction the camera is looking.
            let alignment = null;
            if (!flat && centre) {
                const f = camera.forward;
                const fl = Math.hypot(f.x, f.z) || 1;
                const dx = centre.x - camera.position.x;
                const dz = centre.z - camera.position.z;
                const dl = Math.hypot(dx, dz) || 1;
                alignment = (f.x / fl) * (dx / dl) + (f.z / fl) * (dz / dl);   // 1 = dead ahead
            }

            return {
                flat, point, pixels, back, centre, alignment,
                offset: { left: rect.left, top: rect.top },
                aim: flat ? { x: camera.x, y: camera.y } : { x: camera.target.x, z: camera.target.z },
            };
        }, handle);

        // If the canvas sat at the viewport origin this would prove nothing.
        ok(`${kind}: el canvas está desplazado, así que el rect importa`,
            trip.offset.left > 0 && trip.offset.top > 0, JSON.stringify(trip.offset));

        const near = (a, b, tol) => Math.abs(a - b) < tol;
        ok(`${kind}: proyectar y volver devuelve el mismo punto`,
            trip.flat
                ? near(trip.back.x, trip.point.x, 0.01) && near(trip.back.y, trip.point.y, 0.01)
                : near(trip.back.x, trip.point.x, 0.05) && near(trip.back.z, trip.point.z, 0.05),
            JSON.stringify(trip));

        ok(`${kind}: el centro del canvas es a dónde mira la cámara`,
            trip.flat
                ? near(trip.centre.x, trip.aim.x, 0.01) && near(trip.centre.y, trip.aim.y, 0.01)
                : trip.centre !== null && near(trip.alignment, 1, 1e-6),
            JSON.stringify(trip));

        await page.close();
    }

    // The one difference geometry forces: in three dimensions a pixel can point
    // at the sky and meet no ground at all. The flat camera has no sky.
    const { page } = await open("drive3d.html");
    await page.waitForFunction(() => !!window.raptorDrive3D, { timeout: 15000 });
    const sky = await page.evaluate(() => {
        const api = window.raptorDrive3D;
        const canvas = api.app.canvas;
        const rect = canvas.getBoundingClientRect();
        return {
            up: api.camera.screenToWorld(rect.left + rect.width / 2, rect.top + 2, canvas),
            down: api.camera.screenToWorld(rect.left + rect.width / 2, rect.bottom - 2, canvas),
        };
    });
    ok("3D: apuntar al cielo no devuelve punto, apuntar al suelo sí",
        sky.up === null && sky.down !== null, JSON.stringify(sky));
    await page.close();
});

suite("juegos3d", async () => {
    // The forest game: same generator, same collision, three scenes.
    const { page, errors } = await open("bosque3d.html");
    await page.waitForFunction(() => window.raptorBosque3D?.scene === "menu", { timeout: 15000 });
    ok("el bosque 3D arranca en el menú",
        (await page.evaluate(() => window.raptorBosque3D.scene)) === "menu");

    await page.evaluate(() => window.raptorBosque3D.go("juego", { acorns: 8, seconds: 90 }));
    await page.waitForFunction(() => window.raptorBosque3D.state, { timeout: 15000 });
    await page.waitForTimeout(300);

    const start = await page.evaluate(() => ({ ...window.raptorBosque3D.state }));
    await page.keyboard.down("w");
    await page.waitForTimeout(700);
    await page.keyboard.up("w");
    const moved = await page.evaluate(() => ({ ...window.raptorBosque3D.state }));
    ok("el personaje camina por el bosque 3D",
        Math.hypot(moved.x - start.x, moved.y - start.y) > 0.5,
        `(${start.x.toFixed(1)},${start.y.toFixed(1)}) → (${moved.x.toFixed(1)},${moved.y.toFixed(1)})`);

    // The whole point of the port: the collision is the 2D game's, unchanged.
    const walls = await page.evaluate(async () => {
        const g = window.raptorBosque3D.game;
        g.position.x = 0; g.position.y = 0;
        const kb = window.raptorBosque3D.app.keyboard;
        kb.press("w");
        for (let i = 0; i < 260; i++) await new Promise((r) => requestAnimationFrame(r));
        kb.release("w");
        return { ...g.position };
    });
    ok("los árboles siguen frenando, con el mismo código que en 2D",
        Math.abs(walls.x) < 17 && Math.abs(walls.y) < 13, JSON.stringify(walls));

    const picked = await page.evaluate(async () => {
        const g = window.raptorBosque3D.game;
        const acorn = g.acorns.find((a) => !a.taken);
        g.position.x = acorn.x; g.position.y = acorn.y;
        const before = g.collected;
        for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(r));
        return { before, after: g.collected };
    });
    ok("recoger una bellota suma", picked.after === picked.before + 1, JSON.stringify(picked));
    ok("bosque3d: sin errores", errors.length === 0, errors.join(" | "));
    await page.close();

    // The battle: not a second implementation, the 2D one seen from behind the
    // hull. Everything below is checking that claim rather than trusting it.
    const battle = await open("drive3d.html");
    await battle.page.waitForFunction(() => !!window.raptorDrive3D, { timeout: 15000 });

    const fought = await battle.page.evaluate(async () => {
        const api = window.raptorDrive3D;
        api.player.tank.turretAngle = 45;
        const fired = api.fire(api.player);
        await new Promise((r) => setTimeout(r, 120));
        return {
            fired, shells: api.shells.length,
            enemies: api.enemies.length, allies: api.allies.length,
            turret: api.player.tank.turretAngle, hull: api.player.tank.rotation,
        };
    });
    ok("drive3d: dispara y la torreta gira aparte del casco",
        fought.fired && fought.shells > 0 && fought.turret === 45 && fought.turret !== fought.hull,
        JSON.stringify(fought));
    ok("drive3d: hay dos escuadrones, no solo enemigos",
        fought.enemies === 5 && fought.allies === 5, JSON.stringify(fought));

    // The garage: four designs, and each one really is a different hull — the
    // 3D mesh is the collision outline extruded, so a different silhouette is a
    // different vertex count.
    const garage = await battle.page.evaluate(() => {
        const api = window.raptorDrive3D;
        const seen = [];
        for (const name of ["medium", "light", "heavy", "hunter"]) {
            api.setDesign(api.TANK_DESIGNS[name]);
            seen.push({
                name,
                design: api.player.tank.design.id,
                hp: api.player.tank.maxHp,
                corners: api.player.tank.hull.getColliderVertices().length,
                faces: api.player.tank.hull.getColliderVertices().map((_, i) => api.player.tank.faceForEdge(i).name),
            });
        }
        api.setDesign(api.TANK_DESIGNS.medium);
        return seen;
    });
    ok("drive3d: el garaje cambia de tanque de verdad",
        garage.every((g) => g.design === g.name)
        && new Set(garage.map((g) => g.corners)).size > 1
        && new Set(garage.map((g) => g.hp)).size > 1,
        JSON.stringify(garage));
    // Every hull has a nose and a back; how many plates sit between them is the
    // design's business. The triangular light tank genuinely has no side plate —
    // both of its flanks are inside the frontal arc — and that is the point of
    // deriving armour from the outline instead of assuming four faces.
    ok("drive3d: el blindaje sale del contorno de cada casco",
        garage.every((g) => g.faces.length === g.corners
            && g.faces.includes("Frontal") && g.faces.includes("Trasera"))
        && garage.some((g) => g.faces.includes("Lateral"))
        && garage.find((g) => g.name === "light").faces.length === 3,
        JSON.stringify(garage.map((g) => [g.name, g.faces])));

    // Ammo: the picker changes what actually leaves the barrel.
    const ammo = await battle.page.evaluate(() => {
        const before = window.raptorDrive3D.ammoId();
        window.raptorDrive3D.cycleAmmo();
        const after = window.raptorDrive3D.ammoId();
        window.raptorDrive3D.setAmmo(window.raptorDrive3D.ammo);
        return { before, after };
    });
    ok("drive3d: el selector de munición cambia el proyectil",
        ammo.before === "AP" && ammo.after !== "AP", JSON.stringify(ammo));

    // Auto-aim: cycling the policy locks a target and swings the gun onto it.
    const aimed = await battle.page.evaluate(async () => {
        const api = window.raptorDrive3D;
        const off = api.autoAim.mode;
        api.cycleAim();                              // OFF → NEAREST
        const mode = api.autoAim.mode;
        await new Promise((r) => setTimeout(r, 400));
        const target = api.lockedOn;
        const error = target ? api.player.tank.aimErrorTo(target.position) : null;
        api.autoAim.setMode("off");
        return { off, mode, locked: !!target, error };
    });
    ok("drive3d: el auto-apuntado engancha un objetivo y gira la torreta",
        aimed.off === "off" && aimed.mode === "nearest" && aimed.locked && aimed.error < 90,
        JSON.stringify(aimed));

    // A shot that lands: the panel readout comes from the 2D penetration model
    // against the plate the raycast actually crossed, not from a flat number.
    // Fired nose to nose at two different hulls, three units apart.
    const shootAt = async (index) => battle.page.evaluate(async (i) => {
        const api = window.raptorDrive3D;
        api.startBattle();
        api.autoAim.setMode("off");
        // Everyone out of the way but the one being shot at, so nothing else
        // wanders into the shell's path.
        for (const u of [...api.allies, ...api.enemies]) u.tank.hull.setPosition({ x: 26, y: 18 });
        const foe = api.enemies[i];
        foe.tank.hull.setPosition({ x: 0, y: 0 });
        foe.tank.hull.rotation = 180;                 // nose toward the player
        foe.tank.turretAngle = 180;
        api.player.tank.hull.setPosition({ x: 0, y: -3 });
        api.player.tank.hull.rotation = 0;
        api.player.tank.turretAngle = 0;              // straight up +Y at the foe
        api.fire(api.player);
        await new Promise((r) => setTimeout(r, 700));
        return { design: foe.tank.design.id, impact: api.lastImpact };
    }, index);

    const boxHull = await shootAt(1);   // "medium": a rectangular hull
    ok("drive3d: un impacto llena el panel desde el modelo de penetración",
        boxHull.impact
        && ["Frontal", "Lateral", "Trasera"].includes(boxHull.impact.face)
        && boxHull.impact.armor > 0 && boxHull.impact.penetration > 0
        && boxHull.impact.angle >= 0 && boxHull.impact.angle <= 180,
        JSON.stringify(boxHull));
    ok("drive3d: de frente contra una placa recta el ángulo es casi cero",
        boxHull.design === "medium" && boxHull.impact.face === "Frontal" && boxHull.impact.angle < 20,
        JSON.stringify(boxHull));

    // The same shot against the triangular light tank meets its nose at a
    // steep slope: same plate name, far more effective armour. That is the
    // whole reason armour is derived from the outline instead of assumed.
    const wedgeHull = await shootAt(0);   // "light": a triangular hull
    ok("drive3d: contra un morro en cuña la misma placa cuenta mucho más",
        wedgeHull.design === "light"
        && wedgeHull.impact.face === "Frontal"
        && wedgeHull.impact.angle > boxHull.impact.angle + 30
        && wedgeHull.impact.effectiveArmor > wedgeHull.impact.armor * 2,
        JSON.stringify(wedgeHull));

    // Auto-fire holds the trigger.
    const auto = await battle.page.evaluate(() => {
        window.raptorDrive3D.toggleAutoFire(true);
        const on = window.raptorDrive3D.autoFire;
        window.raptorDrive3D.toggleAutoFire(false);
        return { on, off: window.raptorDrive3D.autoFire };
    });
    ok("drive3d: el fuego automático se puede activar y apagar",
        auto.on === true && auto.off === false, JSON.stringify(auto));

    // The objective: holding the circle *alone* banks time, and an enemy
    // standing on it with you stops the clock.
    const zone = await battle.page.evaluate(async () => {
        const api = window.raptorDrive3D;
        api.startBattle();
        api.setHold(0, 0);
        // Both squadrons drive for the middle, so park them in a corner first —
        // otherwise whether the zone is held or contested is a race.
        for (const u of [...api.allies, ...api.enemies]) u.tank.hull.setPosition({ x: 26, y: 18 });
        api.player.tank.hull.setPosition({ x: api.ZONE.x, y: api.ZONE.y });
        await new Promise((r) => setTimeout(r, 400));
        const held = { ally: api.hold.ally, state: api.hold.state };

        // Now put an enemy on it too: contested, and the clock stops.
        api.enemies[0].tank.hull.setPosition({ x: api.ZONE.x, y: api.ZONE.y });
        await new Promise((r) => setTimeout(r, 60));
        const banked = api.hold.ally;
        await new Promise((r) => setTimeout(r, 350));
        return { held, contestedState: api.hold.state, banked, after: api.hold.ally };
    });
    ok("drive3d: mantener la zona acumula tiempo",
        zone.held.ally > 0 && zone.held.state === "ally", JSON.stringify(zone));
    ok("drive3d: con los dos bandos dentro el reloj se para",
        zone.contestedState === "contested" && Math.abs(zone.after - zone.banked) < 0.02,
        JSON.stringify(zone));

    // The gearbox is the same one the dyno drives.
    const gears = await battle.page.evaluate(() => {
        const api = window.raptorDrive3D;
        const gb = api.player.gearbox;
        gb.setMode("manual");
        const first = gb.label;
        gb.shiftUp();
        return { first, next: gb.label, mode: gb.mode };
    });
    ok("drive3d: la caja de cambios se puede llevar a mano",
        gears.mode === "manual" && gears.first !== gears.next, JSON.stringify(gears));

    // The FSM is running for both squadrons, not just the enemy.
    const fsm = await battle.page.evaluate(() => {
        const api = window.raptorDrive3D;
        return {
            allies: api.allies.map((u) => u.ai.state),
            enemies: api.enemies.map((u) => u.ai.state),
        };
    });
    ok("drive3d: aliados y enemigos corren la misma máquina de estados",
        fsm.allies.length === 5 && fsm.enemies.length === 5
        && fsm.allies.every((s) => typeof s === "string") && fsm.enemies.every((s) => typeof s === "string"),
        JSON.stringify(fsm));

    ok("drive3d: sin errores", battle.errors.length === 0, battle.errors.join(" | "));
    await battle.page.close();
});

// --- El Muro: el segundo juego completo ----------------------------------
//
// Lo que se comprueba no es "la pelota se mueve" sino las tres cosas que
// deciden si el juego se puede jugar: que la pala apunte, que la pelota nunca
// se quede plana, y que no atraviese la pared en un frame largo.
suite("muro", async () => {
    const { page, errors } = await open("muro.html");
    await page.waitForFunction(() => window.raptorMuro?.scene === "menu", { timeout: 15000 });

    // The rules are a pure function of the level: the same wall every time.
    const walls = await page.evaluate(async () => {
        // The level generator is reachable through the scene that uses it.
        // `go()` is a promise: the manager fades out, tears down and builds.
        // Reading the new scene before it lands gets the previous one's state.
        const build = async (level) => {
            await window.raptorMuro.go("juego", { level, score: 0 });
            const game = window.raptorMuro.game;
            return { grid: game.grid.map((r) => r.join("")).join("|"), bricks: game.remaining };
        };
        const a = await build(3);
        const b = await build(3);
        const c = await build(4);
        return { a, b, c };
    });
    ok("el mismo nivel da siempre el mismo muro",
        walls.a.grid === walls.b.grid, `${walls.a.grid} vs ${walls.b.grid}`);
    ok("un nivel más alto trae más muro",
        walls.c.bricks > 0 && walls.c.grid !== walls.a.grid, JSON.stringify({ a: walls.a.bricks, c: walls.c.bricks }));

    await page.evaluate(() => window.raptorMuro.go("juego", { level: 1, score: 0 }));
    await page.waitForFunction(() => window.raptorMuro.state, { timeout: 15000 });

    // The ball waits on the paddle until it is launched — otherwise a life is
    // gone before the player has looked at the screen.
    ok("la pelota espera en la pala",
        await page.evaluate(() => window.raptorMuro.state.stuck === true));

    // The mechanic the whole game rests on: where it hits the paddle decides
    // where it leaves. Hit it left of centre and it must go left.
    const steer = await page.evaluate(() => {
        const game = window.raptorMuro.game;
        const bounce = (offset) => {
            game.stuck = false;
            game.paddle.setPosition({ x: 0 });
            // Just above the paddle, coming down, offset across its face.
            game.ball.setPosition({ x: offset * 0.4, y: game.paddle.position.y + 0.1 });
            game.velocity = { x: 0, y: -3 };
            game._bouncePaddle();
            return { x: game.velocity.x, y: game.velocity.y };
        };
        return { left: bounce(-1), middle: bounce(0), right: bounce(1) };
    });
    ok("la pala apunta: el borde izquierdo manda la pelota a la izquierda",
        steer.left.x < -0.5 && steer.left.y > 0, JSON.stringify(steer));
    ok("y el derecho a la derecha", steer.right.x > 0.5 && steer.right.y > 0, JSON.stringify(steer));
    ok("desde el centro sale casi recta",
        Math.abs(steer.middle.x) < 0.2 && steer.middle.y > 0, JSON.stringify(steer));

    // A ball travelling flat skims the paddle for ten seconds. That is not
    // difficulty, it is waiting, so shallow angles get pushed back out.
    const flat = await page.evaluate(() => {
        const game = window.raptorMuro.game;
        game._setDirection(1, 0.001);
        const speed = Math.hypot(game.velocity.x, game.velocity.y);
        return { dy: Math.abs(game.velocity.y), speed };
    });
    ok("la pelota nunca sale plana", flat.dy > 0.1 && flat.speed > 2, JSON.stringify(flat));

    // Breaking bricks: one hit for a weak one, two for the next, and the score
    // only moves when the brick actually goes.
    const breaking = await page.evaluate(async () => {
        await window.raptorMuro.go("juego", { level: 1, score: 0 });
        const game = window.raptorMuro.game;
        const brick = game.bricks[0];
        const before = { remaining: game.remaining, score: game.score };
        // Park the ball inside it and run one brick pass.
        game.stuck = false;
        game.ball.setPosition({ x: brick.shape.position.x, y: brick.shape.position.y - 0.1 });
        game.velocity = { x: 0, y: 3 };
        game._bounceBricks();
        return {
            before, after: { remaining: game.remaining, score: game.score },
            bounced: game.velocity.y < 0, strength: brick.strength, alive: brick.alive,
        };
    });
    ok("romper un ladrillo lo quita y suma puntos",
        breaking.after.remaining === breaking.before.remaining - 1 && breaking.after.score > breaking.before.score,
        JSON.stringify(breaking));
    ok("y la pelota rebota", breaking.bounced, JSON.stringify(breaking));

    // The substepping: at full speed, one long frame must not step the ball
    // through the wall. Fire it up through the bricks with dt a whole frame.
    const tunnel = await page.evaluate(async () => {
        await window.raptorMuro.go("juego", { level: 1, score: 0 });
        const game = window.raptorMuro.game;
        const target = game.bricks.find((b) => b.alive);
        game.stuck = false;
        game.ball.setPosition({ x: target.shape.position.x, y: target.shape.position.y - 0.6 });
        game.velocity = { x: 0, y: 9 };          // far faster than the game ever goes
        const before = game.remaining;
        game.update(0.05);                        // the longest frame the engine allows
        return { before, after: game.remaining, y: game.ball.position.y };
    });
    ok("un frame largo no atraviesa el muro",
        tunnel.after < tunnel.before, JSON.stringify(tunnel));

    // Clearing the wall is the loop's other end, and it has to carry the score
    // and the lives forward rather than starting over.
    const cleared = await page.evaluate(async () => {
        await window.raptorMuro.go("juego", { level: 2, score: 500, lives: 2 });
        const game = window.raptorMuro.game;
        game.stuck = false;
        // Break every brick through the real path, one at a time.
        let guard = 0;
        while (game.remaining > 0 && guard++ < 500) {
            const brick = game.bricks.find((b) => b.alive);
            game.ball.setPosition({ x: brick.shape.position.x, y: brick.shape.position.y - 0.1 });
            game.velocity = { x: 0, y: 3 };
            game._bounceBricks();
        }
        const atClear = { remaining: game.remaining, score: game.score };
        await new Promise((r) => setTimeout(r, 1600));
        const after = window.raptorMuro.state;
        return { atClear, after, scene: window.raptorMuro.scene };
    });
    ok("tirar el muro entero pasa al nivel siguiente",
        cleared.atClear.remaining === 0 && cleared.scene === "juego" && cleared.after.level === 3,
        JSON.stringify(cleared));
    ok("y se lleva los puntos y las vidas",
        cleared.after.score > 500 && cleared.after.lives === 2, JSON.stringify(cleared));

    // Losing the ball costs a life; the last one ends the game.
    const lives = await page.evaluate(async () => {
        await window.raptorMuro.go("juego", { level: 1, score: 0, lives: 1 });
        const game = window.raptorMuro.game;
        game.stuck = false;
        game.ball.setPosition({ x: 0, y: -10 });
        game.velocity = { x: 0, y: -3 };
        game.update(0.016);
        const after = game.lives;
        await new Promise((r) => setTimeout(r, 1200));
        return { after, scene: window.raptorMuro.scene };
    });
    ok("perder la última vida termina la partida",
        lives.after === 0 && lives.scene === "fin", JSON.stringify(lives));

    // The paddle follows the pointer through the camera — the same
    // `screenToWorld(clientX, clientY, canvas)` the 3D battle calls.
    const pointer = await page.evaluate(async () => {
        await window.raptorMuro.go("juego", { level: 1, score: 0 });
        const game = window.raptorMuro.game;
        const canvas = game.app.canvas;
        const rect = canvas.getBoundingClientRect();
        game.pointerX = rect.left + rect.width * 0.75;   // three quarters across
        game._movePaddle(0.016);
        return { x: game.paddle.position.x, expected: game.camera.screenToWorld(game.pointerX, 0, canvas).x };
    });
    ok("la pala sigue al puntero por la cámara",
        pointer.x > 0.3 && Math.abs(pointer.x - pointer.expected) < 0.01, JSON.stringify(pointer));

    // The whole field has to be visible whatever shape the window is, which is
    // the point of zooming the camera to fit rather than trusting 4:3.
    const fits = await page.evaluate(() => {
        const game = window.raptorMuro.game;
        const canvas = game.app.canvas;
        game._fitCamera();
        const { halfW, halfH } = game.camera.viewExtents(canvas);
        return { halfW, halfH, zoom: game.camera.zoom };
    });
    ok("el campo entero entra en la vista",
        fits.halfW >= 3.0 && fits.halfH >= 2.35, JSON.stringify(fits));

    // Mute runs through the app mixer, not a flag of its own.
    const muting = await page.evaluate(() => {
        const game = window.raptorMuro.game;
        game._toggleMute();
        const on = game.app.audio.muted;
        game._toggleMute();
        return { on, off: game.app.audio.muted };
    });
    ok("silenciar pasa por el mixer de la app",
        muting.on === true && muting.off === false, JSON.stringify(muting));

    // Leaving a scene has to take its DOM with it, pads included.
    const teardown = await page.evaluate(async () => {
        await window.raptorMuro.go("menu");
        await new Promise((r) => setTimeout(r, 200));
        return {
            pads: document.querySelectorAll(".pad").length,
            huds: document.querySelectorAll(".hud").length,
            scene: window.raptorMuro.scene,
        };
    });
    ok("salir de la partida se lleva su HUD y sus mandos",
        teardown.pads === 0 && teardown.huds === 0 && teardown.scene === "menu", JSON.stringify(teardown));

    ok("muro: sin errores", errors.length === 0, errors.join(" | "));
    await page.close();
});

// --- Las Salas: trazado de rayos ------------------------------------------
//
// Lo que se comprueba no es "sale una imagen" sino las tres cosas de las que
// depende que sea trazado de rayos y no una mancha: que los rayos encuentren el
// edificio, que acumular promedie de verdad, y que los rebotes aporten luz.
// --- La política de resolución automática, simulada ------------------------

suite("ráfaga", async () => {
    const { createPhotons } = await import("../salas/photons.js");
    const { buildWindow, spawnPoint } = await import("../salas/world.js");

    const seed = 20261229;
    const inicio = spawnPoint(seed);
    const mundo = buildWindow({ seed, centre: { c: 0, r: 0 }, radius: 3, lamps: false });
    const ojo = { x: inicio.x, y: inicio.y + 1.6, z: inicio.z };

    // Una semilla propia: con Math.random la misma prueba mide algo distinto
    // cada vez, y una que falla una de cada veinte veces es peor que ninguna.
    let semilla = 7;
    const dado = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };

    const correr = (dir, segundos) => {
        const ph = createPhotons({ random: dado });
        ph.fire(ojo, dir, {});
        const paso = 1 / 60;
        for (let t = 0; t < segundos; t += paso) ph.update(paso, mundo.boxes);
        return ph;
    };

    const ph = createPhotons({ random: dado });
    const salidas = ph.fire(ojo, { x: 1, y: 0, z: 0 }, {});
    ok("una ráfaga sale del ojo con todas sus chispas", salidas === 8 && ph.count === 8,
        `${salidas} chispas, todas vivas`);

    // Lo que de verdad importa: que reboten en las paredes y no las atraviesen.
    // Un fotón que se cuela por una pared no se nota mirando —sigue brillando—
    // pero alumbra la sala de al lado desde dentro del muro.
    const vuelo = correr({ x: 1, y: 0, z: 0 }, 1.2);
    const rebotes = vuelo.all.reduce((a, p) => a + p.bounces, 0);
    const dentro = vuelo.all.every((p) => {
        const sala = mundo.boxes.some((b) => b.passable !== true
            && p.pos.x > b.min.x && p.pos.x < b.max.x
            && p.pos.y > b.min.y && p.pos.y < b.max.y
            && p.pos.z > b.min.z && p.pos.z < b.max.z);
        return !sala;
    });
    ok("las chispas rebotan en las paredes y no las atraviesan",
        rebotes > 0 && dentro,
        `${rebotes} rebotes en 1,2 s y ninguna de las ${vuelo.count} acabó dentro de un muro`);

    // Se apagan solas: una ráfaga que no muere es una lámpara que te seguiría
    // por el edificio entero, y encima ocupando el presupuesto de luces.
    const muerta = correr({ x: 1, y: 0, z: 0 }, 4);
    ok("y se apagan solas cuando se les acaba la vida",
        muerta.count === 0, "a los 4 segundos no queda ninguna");

    // Mismo disparo, mismo vuelo. Las chispas no son parte del edificio —son
    // lo único aquí que no sale del hash— pero dentro de una partida tienen
    // que ser repetibles o no hay forma de medir nada sobre ellas.
    semilla = 7; const a = correr({ x: 0.3, y: 0, z: 1 }, 0.8);
    semilla = 7; const b = correr({ x: 0.3, y: 0, z: 1 }, 0.8);
    const iguales = a.count === b.count && a.all.every((p, i) =>
        Math.abs(p.pos.x - b.all[i].pos.x) < 1e-12 && Math.abs(p.pos.z - b.all[i].pos.z) < 1e-12);
    ok("y dos ráfagas iguales vuelan igual", iguales,
        `${a.count} chispas en las mismas coordenadas, bit a bit`);

    // El brillo baja con cada pared. Sin esto una chispa que lleva seis
    // rebotes alumbra como recién salida, que es una luz que no pierde nada.
    const gastada = correr({ x: 1, y: 0, z: 0 }, 1.5);
    const conRebotes = gastada.all.filter((p) => p.bounces > 0);
    const pierde = conRebotes.every((p) => p.energy < 1);
    ok("y lo que queda de una chispa baja en cada rebote",
        conRebotes.length > 0 && pierde,
        `${conRebotes.length} con rebotes, la más gastada en ${
            Math.min(...conRebotes.map((p) => +p.energy.toFixed(2)))}`);
});

suite("gente sombra", async () => {
    const { createShades, VANISH_NEAR, SEEN_PATIENCE, FLEE_TIME, LOOK_COS, APPEAR_MIN, APPEAR_MAX } =
        await import("../salas/shades.js");
    const { buildWindow, spawnPoint } = await import("../salas/world.js");

    const seed = 20261229;
    const inicio = spawnPoint(seed);
    const mundo = buildWindow({ seed, centre: { c: 0, r: 0 }, radius: 3, lamps: false });

    let semilla = 31;
    const dado = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
    const ojoDe = (p) => ({ x: p.x, y: p.y + 1.62, z: p.z });
    const plano = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

    // El edificio tiene que ofrecer sitios donde asomarse, y tienen que ser
    // sitios de verdad. Sin esto todo lo demás da igual: una presencia que
    // aparece en mitad de una sala no se asoma, está de pie en el salón.
    ok("el edificio dice dónde se puede uno asomar",
        mundo.perches.length > 30
        && mundo.perches.some((p) => p.kind === "puerta")
        && mundo.perches.some((p) => p.kind === "bloque"),
        `${mundo.perches.length} sitios: `
        + `${mundo.perches.filter((p) => p.kind === "puerta").length} marcos de puerta `
        + `y ${mundo.perches.filter((p) => p.kind === "bloque").length} esquinas de bloque`);

    // Y SÓLO en esos sitios.
    const g = createShades({ random: dado });
    const ojo = ojoDe(inicio);
    for (let t = 0; t < 40; t += 1 / 30) {
        g.update(1 / 30, { perches: mundo.perches, boxes: mundo.boxes, eye: ojo });
    }
    const fuera = g.shades.filter((s) => s.out)
        .filter((s) => !mundo.perches.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 1e-6));
    ok("y sólo salen por ahí, nunca en mitad de una sala",
        g.timesSeen > 0 && fuera.length === 0,
        `${g.timesSeen} salidas en 40 s, ${fuera.length} fuera de un borde`);

    // La distancia a la que nacen. Demasiado cerca y las ves enteras; de­masiado
    // lejos y no las ves nunca.
    const distancias = [];
    const g2 = createShades({ random: dado });
    for (let t = 0; t < 120; t += 1 / 30) {
        const r = g2.update(1 / 30, { perches: mundo.perches, boxes: mundo.boxes, eye: ojo });
        for (const donde of r.appeared) distancias.push(plano(donde, ojo));
    }
    ok("y nacen ni encima ni fuera de alcance",
        distancias.length > 3
        && distancias.every((d) => d >= APPEAR_MIN - 0.01 && d <= APPEAR_MAX + 0.01),
        `${distancias.length} apariciones entre ${Math.min(...distancias).toFixed(1)} `
        + `y ${Math.max(...distancias).toFixed(1)} m (pedido ${APPEAR_MIN}–${APPEAR_MAX})`);

    // --- Lo que la echa ---------------------------------------------------
    //
    // MIRARLA, no alumbrarla. Son dos cosas distintas y de las dos la que da
    // miedo es la primera: la barra de los ojos emite, así que se la ve a
    // oscuras, y lo que la echa es que te des la vuelta hacia ella.
    //
    // Y casi al instante. Medio segundo —lo que había— da tiempo a enfocarla,
    // reconocerla y decidir que estaba ahí, que es justo lo contrario del
    // efecto. Pero tampoco un parpadeo: eso no sería haber visto una sombra,
    // sería no haber visto nada.
    const frente = { x: ojo.x, y: 0, z: ojo.z + 9 };
    const mirarDesde = (grados, segundos) => {
        const g = createShades({ random: dado });
        const s = g.place(frente, ojo);
        const r = (grados * Math.PI) / 180;
        const mirada = { x: Math.sin(r), y: 0, z: Math.cos(r) };
        for (let t = 0; t < segundos; t += 1 / 120) {
            g.update(1 / 120, { perches: [], boxes: [], eye: ojo, look: mirada });
            if (!s.out) return { ido: true, en: t + 1 / 120 };
        }
        return { ido: false, en: segundos };
    };

    const dePlano = mirarDesde(0, 3);
    ok("mirarla la echa, y casi al instante",
        dePlano.ido && dePlano.en < 0.35 && dePlano.en > 0.05,
        `de frente desaparece en ${dePlano.en.toFixed(2)} s `
        + `(${SEEN_PATIENCE} s de gracia más ${FLEE_TIME} s de meterse)`);

    // De reojo NO. Esa diferencia es el juego entero: con el campo de visión
    // completo no se la vería nunca, porque se iría antes de entrar en cuadro.
    const deReojo = mirarDesde(45, 3);
    const justoFuera = mirarDesde(30, 3);
    ok("pero de reojo aguanta: tenés que girarte hacia ella",
        !deReojo.ido && !justoFuera.ido,
        `a 45° y a 30° del centro aguanta los 3 s enteros `
        + `(el cono es de ${(Math.acos(LOOK_COS) * 180 / Math.PI).toFixed(0)}° a cada lado)`);

    // Acercarse la echa sin aviso. Esto es lo que hace que nunca se pueda
    // comprobar que había algo: la que mirabas no está cuando llegás.
    const g5 = createShades({ random: dado });
    const cerca = { x: ojo.x, y: 0, z: ojo.z + VANISH_NEAR - 0.6 };
    g5.place(cerca, ojo);
    let seFue = false;
    for (let t = 0; t < 2; t += 1 / 60) {
        g5.update(1 / 60, { perches: [], boxes: [], eye: ojo });
        if (!g5.shades[0].out) { seFue = true; break; }
    }
    ok("y si te acercás se va antes de que llegues, sin que la alumbres",
        seFue,
        `a ${(VANISH_NEAR - 0.6).toFixed(1)} m, con la linterna apagada, se fue sola`);

    // --- Cómo se ve -------------------------------------------------------
    //
    // Asomarse es salir de detrás del borde. Si el cuerpo está en el mismo
    // sitio con peek 0 que con peek 1, no se asoma nadie: aparece y ya, que es
    // justo lo que no se quería.
    const g6 = createShades({ random: dado });
    const s6 = g6.place(frente, ojo);
    const dentro = () => {
        const b = g6.boxes();
        return b.length === 0 ? null : (b[0].min.z + b[0].max.z) / 2;
    };
    s6.peek = 1;
    const asomada = dentro();
    s6.peek = 0.05;
    const escondida = dentro();
    ok("asomarse es salir de detrás del borde, no aparecer",
        asomada !== null && escondida !== null && (escondida - asomada) > 0.4,
        `escondida está ${(escondida - asomada).toFixed(2)} m más atrás que asomada`);

    // Tres cajas por figura, y sólo la de arriba brilla: los ojos. Si
    // brillara el cuerpo sería una lámpara con forma de persona.
    s6.peek = 1;
    const cajas = g6.boxes();
    const brillan = cajas.filter((b) => b.emissive[0] + b.emissive[1] + b.emissive[2] > 0.01);
    const alto = Math.max(...cajas.map((b) => b.max.y));
    ok("es un cuerpo oscuro con los ojos encendidos, no una lámpara",
        cajas.length === 3 && brillan.length === 1
        && brillan[0].min.y > alto - 0.45 && alto > 1.7,
        `${cajas.length} cajas de ${alto.toFixed(2)} m, brilla ${brillan.length}: `
        + `la de ${brillan[0].min.y.toFixed(2)} m`);

    // El torso sale más que las piernas. Una caja alineada a los ejes no gira,
    // así que la inclinación es ese escalón y nada más — pero tiene que estar.
    const piernas = cajas.find((b) => b.min.y < 0.01);
    const torso = cajas.find((b) => b.min.y > 0.5 && b.max.y > 1.5);
    const paso = Math.abs((torso.min.z + torso.max.z) / 2 - (piernas.min.z + piernas.max.z) / 2);
    ok("y se inclina: el torso sale más que los pies",
        paso > 0.1,
        `el torso va ${(paso * 100).toFixed(0)} cm por delante de las piernas`);

    // Y no caben más de las que el shader puede dibujar.
    const g7 = createShades({ random: dado, count: 3 });
    for (const s of g7.shades) { s.out = true; s.peek = 1; s.x = Math.random() * 50; s.z = 0; }
    ok("y nunca se piden más cajas de las que el shader tiene",
        g7.boxes().length <= 9,
        `tres presentes a la vez dan ${g7.boxes().length} cajas, y el shader tiene 9`);

    // --- Lo que no hace ---------------------------------------------------
    //
    // No te tocan nunca, y por eso no hay forma de perder. Se comprueba que
    // ni siquiera existe el concepto: nada que devuelva «te alcanzó».
    const g8 = createShades({ random: dado });
    g8.place({ x: ojo.x, y: 0, z: ojo.z + 12 }, ojo);
    let jamas = true;
    for (let t = 0; t < 30; t += 1 / 30) {
        const r = g8.update(1 / 30, { perches: mundo.perches, boxes: mundo.boxes, eye: ojo });
        if ("caught" in r) { jamas = false; break; }
    }
    ok("y nunca te alcanzan: no hay forma de perder",
        jamas,
        "treinta segundos de simulación sin que aparezca nada parecido a «te alcanzó»");

    // Dos por el mismo marco se leen como un fallo de dibujo, no como dos.
    const g9 = createShades({ random: dado });
    let juntas = 0;
    for (let t = 0; t < 90; t += 1 / 30) {
        g9.update(1 / 30, { perches: mundo.perches, boxes: mundo.boxes, eye: ojo });
        const fuera2 = g9.shades.filter((s) => s.out);
        for (let i = 0; i < fuera2.length; i++) {
            for (let j = i + 1; j < fuera2.length; j++) {
                if (plano(fuera2[i], fuera2[j]) < 2.5) juntas++;
            }
        }
    }
    ok("y no se amontonan dos en el mismo borde",
        juntas === 0,
        `noventa segundos y ${juntas} fotogramas con dos a menos de 2.5 m`);
});

suite("nombre del renderer", async () => {
    const { shortRendererName } = await import("../components/raptorEngine.js");
    // Cadenas reales. La de Samsung es la que falló en un teléfono de verdad:
    // ANGLE anidado dentro de ANGLE, y un fabricante con una coma en medio del
    // nombre, que es justo lo que rompe partir por comas.
    const casos = [
        ["ANGLE (Samsung Electronics Co., Ltd., ANGLE ((Samsung Xclipse 540) on Vulkan 1.3.304), OpenGL ES 3.2)",
            "Samsung Xclipse 540"],
        ["ANGLE (Qualcomm, Adreno (TM) 730, OpenGL ES 3.2)", "Adreno (TM) 730"],
        ["ANGLE (ARM, Mali-G78 MP24, OpenGL ES 3.2)", "Mali-G78 MP24"],
        ["ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0, D3D11)", "NVIDIA GeForce RTX 3080"],
        ["ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)", "Apple M2 Pro"],
        ["ANGLE (AMD, AMD Radeon RX 6800 XT (0x000073BF) Direct3D11 vs_5_0 ps_5_0, D3D11)", "AMD Radeon RX 6800 XT"],
        ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
            "SwiftShader (Subzero)"],
        ["WebKit WebGL", "WebKit WebGL"],
    ];
    const mal = casos.filter(([crudo, esperado]) => shortRendererName(crudo) !== esperado)
        .map(([crudo, esperado]) => `${esperado} → ${shortRendererName(crudo)}`);
    ok("el nombre de la tarjeta se recorta a lo que nombra el aparato",
        mal.length === 0,
        mal.length === 0 ? `${casos.length} cadenas reales, todas` : mal.join(" · "));

    // Y nunca vacío: un limpiador que se lleva el nombre entero deja la fila
    // sin información y sin forma de notarlo.
    const raros = ["", "   ", "ANGLE (", "ANGLE ()", "Vulkan 1.3.0", "(((", "ANGLE (Google, Vulkan 1.3.0, x)"];
    const vacios = raros.filter((r) => r.trim() && !shortRendererName(r));
    ok("y nunca se lleva el nombre entero por delante",
        vacios.length === 0,
        `${raros.length} cadenas rotas o raras, ninguna acaba en vacío`);
});

suite("auto-resolución", async () => {
    const { createAutoScale } = await import("../salas/autoScale.js");
    const ALTURAS = [144, 200, 288, 360, 480, 600, 720, 900];

    // Simula una máquina entera: dado un modelo de lo que cuesta cada altura,
    // dejar correr la política y ver dónde acaba. Lo que importa no es dónde
    // acaba sino si se queda quieta: una regla así falla oscilando, y una
    // oscilación tarda segundos en aparecer, no sale en una captura y se
    // confunde con "a veces va mal".
    const correr = (coste, { arranque = 3, ticks = 400 } = {}) => {
        const auto = createAutoScale({ levels: ALTURAS });
        let i = arranque;
        const cambios = [];
        for (let t = 0; t < ticks; t++) {
            const antes = i;
            i = auto.step(i, coste(ALTURAS[i]), 0.5, ALTURAS.length - 1);
            if (i !== antes) cambios.push({ t, alto: ALTURAS[i] });
        }
        return {
            alto: ALTURAS[i],
            fps: coste(ALTURAS[i]),
            cambios,
            // Cambios en la segunda mitad: si sigue moviéndose después de
            // 100 segundos, es que no va a parar.
            tarde: cambios.filter((c) => c.t >= ticks / 2).length,
        };
    };

    // El teléfono de la captura: 900p daba 36 fps, y el coste va con los
    // píxeles. Antes se quedaba ahí, porque 36 caía dentro de la banda muerta.
    const telefono = correr((h) => 36 * (900 / h));
    ok("en un teléfono que no da 900p, se queda donde sí va fluido",
        telefono.fps >= 45 && telefono.tarde === 0,
        `acaba en ${telefono.alto}p a ${Math.round(telefono.fps)} fps, `
        + `${telefono.cambios.length} cambios y ninguno pasados los 100 s`);

    // El caso que rompe una banda muerta sola: una máquina donde un escalón
    // cruza la banda entera de un salto. 480p da 58 (invita a subir) y 600p da
    // 40 (obliga a bajar), así que sin techo aprendido sube y baja para
    // siempre, reconstruyendo las texturas y tirando lo acumulado cada vez.
    const filo = correr((h) => (h >= 600 ? 40 : 58));
    ok("y no se persigue la cola cuando un escalón cruza la banda entera",
        filo.tarde === 0 && filo.cambios.length <= 3,
        `probó ${filo.alto === 480 ? "600p, no dio, y volvió a 480p" : filo.alto + "p"}: `
        + `${filo.cambios.length} cambios en total, ninguno pasados los 100 s`);

    // Y una máquina a la que le sobra todo: sube hasta arriba y se queda.
    const bestia = correr(() => 300, { arranque: 0 });
    ok("en una máquina que le sobra, sube hasta el tope y se para ahí",
        bestia.alto === 900 && bestia.tarde === 0,
        `de 144p a ${bestia.alto}p en ${bestia.cambios.length} pasos, y ahí se queda`);

    // El techo aprendido se olvida cuando cambia lo que cuesta un fotograma
    // por razones ajenas a la resolución: otra ventana, otro número de rebotes.
    const auto = createAutoScale({ levels: ALTURAS });
    for (let t = 0; t < 10; t++) auto.step(5, 10, 0.5, ALTURAS.length - 1);
    const aprendido = auto.cap;
    auto.forget();
    ok("y lo aprendido se olvida cuando cambia el coste de un fotograma",
        aprendido < ALTURAS.length - 1 && auto.cap === ALTURAS.length - 1,
        `aprendió un techo de ${ALTURAS[aprendido]}p y al olvidarlo vuelve a ${ALTURAS[auto.cap]}p`);
});

suite("salas", async () => {
    // --- El mundo infinito, sin navegador ---
    const W = await import("../salas/world.js");
    const seed = 20261229;
    const firma = (win) => win.boxes
        .map((b) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, b.material, ...b.albedo]
            .map((v) => v.toFixed(4)).join())
        .sort().join("|");

    // Antes que nada: que ninguna caja salga con coordenadas sin definir.
    // `box()` toma arrays, y pasarle {x,y,z} no da error — devuelve una caja
    // con las seis coordenadas undefined, que es invisible. Así viajaron todas
    // las placas de los interruptores durante una versión entera, y sólo
    // apareció cuando la firma de arriba intentó llamar a toFixed sobre una.
    const sanas = (win) => win.boxes.every((b) =>
        Number.isFinite(b.min.x) && Number.isFinite(b.min.y) && Number.isFinite(b.min.z)
        && Number.isFinite(b.max.x) && Number.isFinite(b.max.y) && Number.isFinite(b.max.z)
        && Array.isArray(b.albedo) && b.albedo.length === 3);
    const conLuz = W.buildWindow({ seed, centre: { c: 0, r: 0 }, radius: 3, lamps: true });
    const sinLuz = W.buildWindow({ seed, centre: { c: 0, r: 0 }, radius: 3, lamps: false });
    ok("ninguna caja sale con coordenadas sin definir",
        sanas(conLuz) && sanas(sinLuz),
        `${conLuz.boxes.length} cajas con las lámparas encendidas y `
        + `${sinLuz.boxes.length} apagadas, todas con seis números de verdad`);

    const home = W.buildWindow({ seed, centre: { c: 0, r: 0 }, radius: 3 });
    ok("la misma ventana sale siempre igual",
        firma(home) === firma(W.buildWindow({ seed, centre: { c: 0, r: 0 }, radius: 3 })),
        `${home.boxes.length} cajas`);
    ok("otra semilla da otro edificio",
        firma(home) !== firma(W.buildWindow({ seed: 99, centre: { c: 0, r: 0 }, radius: 3 })));

    // Lo que hace que "infinito" signifique algo: dos ventanas que se solapan
    // tienen que describir lo que comparten exactamente igual. Si no, el
    // edificio se reordena a tus espaldas mientras caminás.
    const dentroDe = (box, c0, c1, r0, r1) => box.min.x >= W.colEdge(c0, seed)
        && box.max.x <= W.colEdge(c1 + 1, seed)
        && box.min.z >= W.rowEdge(r0, seed)
        && box.max.z <= W.rowEdge(r1 + 1, seed);
    let discrepancias = 0;
    let compartidas = 0;
    for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [-2, 1], [3, -2], [2, 3]]) {
        const A = W.buildWindow({ seed, centre: { c: 0, r: 0 }, radius: 3 });
        const B = W.buildWindow({ seed, centre: { c: dc, r: dr }, radius: 3 });
        const c0 = Math.max(-3, dc - 3) + 1;
        const c1 = Math.min(3, dc + 3) - 1;
        const r0 = Math.max(-3, dr - 3) + 1;
        const r1 = Math.min(3, dr + 3) - 1;
        if (c1 < c0 || r1 < r0) continue;
        const clave = (b) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, b.material].map((v) => v.toFixed(4)).join();
        const sa = new Set(A.boxes.filter((b) => dentroDe(b, c0, c1, r0, r1)).map(clave));
        const sb = new Set(B.boxes.filter((b) => dentroDe(b, c0, c1, r0, r1)).map(clave));
        compartidas += sa.size;
        discrepancias += [...sa].filter((k) => !sb.has(k)).length + [...sb].filter((k) => !sa.has(k)).length;
    }
    ok("dos ventanas solapadas describen igual lo que comparten",
        discrepancias === 0, `${compartidas} cajas compartidas · ${discrepancias} discrepancias`);

    // Y a miles de metros, ida y vuelta.
    const lejos = [[12, 0], [40, 25], [-60, -33], [250, -140], [-1800, 940]];
    let distintas = 0;
    for (const [c, r] of lejos) {
        const ida = firma(W.buildWindow({ seed, centre: { c, r }, radius: 3 }));
        const vuelta = firma(W.buildWindow({ seed, centre: { c, r }, radius: 3 }));
        if (ida !== vuelta) distintas++;
    }
    ok("volver a una celda lejana devuelve el mismo edificio",
        distintas === 0, `${lejos.length} celdas, hasta (${lejos[lejos.length - 1]})`);

    // Un mundo infinito donde quedás encerrado no es un mundo: inundación
    // sobre las celdas, pasando solo por paredes con puerta.
    const alcance = (R = 18) => {
        const vistos = new Set(["0,0"]);
        const cola = [[0, 0]];
        while (cola.length > 0) {
            const [c, r] = cola.pop();
            const aqui = W.roomIdOf(c, r, seed);
            const salidas = [[c + 1, r, 0, c + 1, r], [c - 1, r, 0, c, r], [c, r + 1, 1, c, r + 1], [c, r - 1, 1, c, r]];
            for (const [nc, nr, eje, dc, dr] of salidas) {
                if (Math.abs(nc) > R || Math.abs(nr) > R || vistos.has(`${nc},${nr}`)) continue;
                const abierto = W.roomIdOf(nc, nr, seed) === aqui || W.hasDoor(dc, dr, eje, seed);
                if (!abierto) continue;
                vistos.add(`${nc},${nr}`);
                cola.push([nc, nr]);
            }
        }
        return vistos.size / ((2 * R + 1) ** 2);
    };
    const share = alcance();
    ok("se puede caminar por casi todo el edificio",
        share > 0.9, `${(share * 100).toFixed(1)} % de las celdas alcanzables desde el origen`);

    // Una sala en L tiene el centro de su caja envolvente en la muesca, que es
    // la sala de al lado. Ahí colgaba la lámpara.
    let fuera = 0;
    let lamparas = 0;
    for (let c = -6; c <= 6; c++) {
        for (let r = -6; r <= 6; r++) {
            const info = W.roomInfo(W.roomIdOf(c, r, seed), seed);
            if (!info.lit) continue;
            lamparas++;
            if (W.roomIdOf(info.anchor.cell.c, info.anchor.cell.r, seed) !== info.id) fuera++;
        }
    }
    ok("cada lámpara cuelga dentro de su propia sala",
        fuera === 0, `${fuera} fuera de ${lamparas} comprobadas`);

    // Se empieza con luz y con sitio para moverse. Las dos salieron de bugs:
    // una primera versión elegía la sala más cercana al origen, que estaba a
    // oscuras; la segunda pedía luz y cayó dentro del armario que había en
    // medio de la sala, con el jugador sellado dentro de una caja.
    let aOscuras = 0;
    let atrapados = 0;
    for (const semilla of [20261229, 1, 2, 3, 77, 1234, 999]) {
        const punto = W.spawnPoint(semilla);
        const sala = W.roomInfo(W.roomIdOf(
            W.cellAt(punto.x, punto.z, semilla).c, W.cellAt(punto.x, punto.z, semilla).r, semilla), semilla);
        if (!sala.lit) aOscuras++;
        const win = W.buildWindow({ seed: semilla, centre: W.cellAt(punto.x, punto.z, semilla), radius: 3 });
        const radio = 0.3;
        const dentro = win.boxes.filter((b) => !b.passable && b.max.y > 0.05 && b.min.y < 1.62
            && punto.x + radio > b.min.x && punto.x - radio < b.max.x
            && punto.z + radio > b.min.z && punto.z - radio < b.max.z);
        if (dentro.length > 0) atrapados++;
    }
    ok("se empieza en una sala con luz", aOscuras === 0, `${aOscuras} de 7 semillas a oscuras`);
    ok("y con sitio para dar un paso", atrapados === 0, `${atrapados} de 7 semillas atrapadas en un mueble`);

    // Presupuestos: la ventana tiene que caber en la textura, y ninguna celda
    // de la rejilla pasar del tope de los bucles del shader.
    const gridMod = await import("../salas/grid.js");
    let masCajas = 0;
    let peorCelda = 0;
    let masGrandes = 0;
    for (let i = 0; i < 40; i++) {
        const win = W.buildWindow({ seed, centre: { c: i * 7 - 100, r: i * 5 - 60 }, radius: 3 });
        const g = gridMod.buildGrid(win.boxes, { cells: gridMod.GRID_CELLS });
        masCajas = Math.max(masCajas, win.boxes.length);
        peorCelda = Math.max(peorCelda, g.biggestCell);
        masGrandes = Math.max(masGrandes, g.bigCount);
        // Ninguna caja puede perderse entre la rejilla y la lista de grandes.
        const vistas = new Set(g.big);
        for (let k = 0; k < g.entries; k++) vistas.add(g.indexData[k * 4]);
        if (vistas.size !== win.boxes.length) peorCelda = 1e9;
    }
    ok("la ventana cabe en la textura de escena",
        masCajas <= W.MAX_BOXES, `${masCajas} cajas de ${W.MAX_BOXES}`);
    ok("ninguna celda de la rejilla pasa del tope del shader (ni pierde cajas)",
        peorCelda <= gridMod.MAX_CELL_BOXES, `peor celda ${peorCelda} de ${gridMod.MAX_CELL_BOXES}`);
    ok("las cajas que cubren todo el plano salen de la rejilla",
        masGrandes >= 1 && masGrandes <= gridMod.MAX_BIG_BOXES, `${masGrandes} grandes`);

    // --- La página ---
    const { page, errors } = await open("salas.html");
    await page.waitForFunction(() => !!window.raptorSalas, { timeout: 25000 });
    // Rasterizador por software: trazar pequeño o cada fotograma tarda eones.
    // Para todo lo que sigue, la linterna queda dada. En el juego es un
    // fogonazo que dura lo que lo aprietes, pero lo que estas pruebas miden es
    // el trazador con una luz delante: tener que sostener un botón en cada una
    // sería medir el botón. El mecanismo tiene su propia prueba, y es la única
    // que lo toca.
    await page.evaluate(() => {
        window.raptorSalas.setScale(0);
        window.raptorSalas.bounces = 2;
        window.raptorSalas.torchHold = false;
    });

    // Qué dibuja de verdad. Un navegador sin aceleración no falla: cae a un
    // rasterizador por software y sigue, dos o tres órdenes de magnitud más
    // despacio y sin decir nada. Aquí debajo siempre es software, y el valor de
    // esta prueba es que lo detecte: si el día que esto corra sobre una GPU de
    // verdad siguiera diciendo "software", el detector estaría roto.
    const renderer = await page.evaluate(() => window.raptorSalas.app.renderer);
    const rendererName = renderer.name || renderer.text;
    ok("la demo sabe decir qué está dibujando de verdad",
        renderer.exact === true && renderer.software === true
        && /swiftshader|llvmpipe|softpipe/i.test(rendererName),
        `informa: ${rendererName}`);
    await page.waitForTimeout(600);

    ok("el acumulador tiene precisión de coma flotante",
        ["float", "half"].includes(await page.evaluate(() => window.raptorSalas.precision)),
        await page.evaluate(() => window.raptorSalas.precision));

    // Estadísticas de un búfer: media y máximo de la suma RGB.
    const measure = (mode, bounces, settle = 2600, esperarMuestras = 0) =>
        page.evaluate(async ([m, bn, ms, nMin]) => {
        const api = window.raptorSalas;
        api.bounces = bn;
        api.debug = m;
        await new Promise((r) => setTimeout(r, ms));
        // Y, cuando lo que se mide es cuánto mejora al acumular, esperar a que
        // haya muestras de verdad: cuántas entran en dos segundos y medio
        // depende de la máquina y del peso de la escena, no de la física que
        // se está comprobando.
        if (nMin > 0) {
            const hasta = Date.now() + 25000;
            while (api.samples < nMin && Date.now() < hasta) await new Promise((r) => setTimeout(r, 150));
        }
        const px = api.readTarget();
        let sum = 0, max = 0, nonZero = 0;
        for (let i = 0; i < px.length; i += 4) {
            const v = px[i] + px[i + 1] + px[i + 2];
            sum += v;
            if (v > max) max = v;
            if (v > 1e-6) nonZero++;
        }
        const n = px.length / 4;
        // Ruido, medido como diferencia media entre píxeles vecinos. Ni el
        // máximo ni la cola sirven: los dos están dominados por sitios que son
        // legítimamente brillantes —un panel, el suelo justo debajo— y que
        // salen igual de brillantes con una muestra que con mil. El ruido, en
        // cambio, es exactamente lo que hace que dos vecinos difieran cuando la
        // imagen de verdad es suave, y es lo único que promediar quita.
        const [ancho, alto] = api.traceSize;
        const valor = (x, y) => {
            const i = (y * ancho + x) * 4;
            return px[i] + px[i + 1] + px[i + 2];
        };
        let aspereza = 0;
        let pares = 0;
        for (let y = 0; y < alto; y++) {
            for (let x = 0; x + 1 < ancho; x++) { aspereza += Math.abs(valor(x, y) - valor(x + 1, y)); pares++; }
        }
        return { mean: sum / n, max, aspereza: aspereza / pares, nonZero: nonZero / n, samples: api.samples };
    }, [mode, bounces, settle, esperarMuestras]);

    // Modo 1: la normal de la cara golpeada. Si los rayos no encontraran el
    // edificio esto sería cielo, no geometría.
    const normals = await measure(1, 2, 1200);
    ok("los rayos encuentran el edificio en toda la pantalla",
        normals.nonZero > 0.99, JSON.stringify(normals));

    // El que importa. Acumular tiene que *promediar*: la media de muchas
    // muestras debe coincidir con la esperanza de una sola. Cuando el búfer de
    // historia se leía negro —una textura float con filtro lineal sin la
    // extensión que lo permite queda incompleta y se muestrea en negro— el
    // resultado era color/n, y la imagen se oscurecía cuanto más convergía.
    // Con tres rebotes, no con uno: las luciérnagas —el píxel suelto que vuelve
    // cien veces más brillante que sus vecinos— nacen de los caminos
    // indirectos, así que con luz directa sola no hay nada que aplanar.
    //
    // Y mirando al suelo, sin ninguna lámpara en cuadro: el brillo de un panel
    // emisivo no tiene azar, así que sale idéntico en una muestra y en mil y
    // se come el máximo, que es justo la cifra que esto quiere comparar.
    await page.evaluate(() => {
        const api = window.raptorSalas;
        api.player.pitch = -32;
        api.resetAccumulation();
    });
    const oneSample = await measure(5, 3, 2600);      // camino completo, sin mezclar
    const averaged = await measure(0, 3, 2600, 48);   // el mismo camino, acumulado
    const ratio = averaged.mean / oneSample.mean;
    ok("acumular promedia en vez de dividir",
        ratio > 0.8 && ratio < 1.25,
        `media 1 muestra ${oneSample.mean.toFixed(4)} · acumulada ${averaged.mean.toFixed(4)} · razón ${ratio.toFixed(2)}`);
    // Y promediar tiene que *servir*: el máximo de una muestra suelta está lleno
    // de luciérnagas que el promedio aplana.
    //
    // Aquí decía que el ruido baja como 1/√n y que con 16 muestras lo esperable
    // era un factor cercano a 4. Eso es verdad del ruido y mentira de esta
    // medida: la diferencia media entre vecinos no es solo ruido, también es el
    // dibujo —bordes, degradados, el borde del haz— y eso no se promedia nunca.
    // Hay un suelo, así que el cociente no tiende a √n sino a
    // (ruido + señal) / señal. Medida la curva entera en esta misma pose:
    //
    //     n=1  0,073   n=18  0,040 (1,8×)   n=48  0,031 (2,4×)   n=96  0,027 (2,7×)
    //
    // El suelo está por 0,025. Con 16 muestras el techo de lo alcanzable ronda
    // 1,8×, así que pedir 2,5 ahí era pedir algo que esta métrica no puede dar;
    // pasaba solo porque el acumulado heredaba un 14 % de una imagen ya
    // convergida y salía más liso de lo que le tocaba. Se mide con 48, donde
    // 2,5× deja margen de verdad.
    ok("promediar quita el ruido",
        averaged.aspereza < oneSample.aspereza / 2.5,
        `diferencia media entre vecinos: ${oneSample.aspereza.toFixed(3)} en una muestra contra `
        + `${averaged.aspereza.toFixed(3)} con ${averaged.samples} acumuladas `
        + `(${(oneSample.aspereza / averaged.aspereza).toFixed(1)}×)`);

    // Luz indirecta: con un rebote solo hay luz directa, así que el techo —que
    // mira hacia abajo, lejos del panel— queda negro. Con más, se ilumina.
    //
    // Con la cámara entera fijada aquí, y no solo el pitch. Cuánto añaden los
    // rebotes depende por completo de hacia dónde se mira, y heredar la pose de
    // la prueba anterior hacía que esta midiera cualquier cosa entre 1,07× y
    // 2,09× según lo que hubiera quedado en cuadro:
    //
    //   - el suelo justo debajo de una lámpara ya recibe casi toda su luz de
    //     forma directa, así que ahí los rebotes añaden poco;
    //   - y mirando hacia arriba la lámpara llena la pantalla — es emisiva, así
    //     que sale idéntica con un rebote y con tres, y hunde la razón a 1,02×.
    //
    // Esta pose mira a una dirección oscura, donde la luz rebotada es casi todo
    // lo que hay, que es justo lo que la prueba dice comprobar.
    await page.evaluate(() => {
        const api = window.raptorSalas;
        const medio = api.world.middle;
        api.player.position.x = medio.x;
        api.player.position.z = medio.z;
        api.player.yaw = 220;
        api.player.pitch = 10;
        api.resetAccumulation();
    });
    const direct = await measure(0, 1, 2600);
    const bounced = await measure(0, 3, 2600);
    ok("más rebotes traen más luz",
        bounced.mean > direct.mean * 1.15,
        `1 rebote ${direct.mean.toFixed(4)} · 3 rebotes ${bounced.mean.toFixed(4)}`);

    // Moverse invalida lo acumulado: eran estimaciones de lo que veía otra
    // cámara. Con una tecla de verdad y no moviendo al jugador por fuera de su
    // `update`, que es como lo hice primero — el código no tiene forma de ver
    // un cambio que nadie le contó, y el test fallaba por eso y no por el bug
    // que pretendía buscar.
    const moving = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.debug = 0;
        api.resetAccumulation();
        await new Promise((r) => setTimeout(r, 2000));
        const quieto = api.samples;

        api.app.keyboard.press("w");
        await new Promise((r) => setTimeout(r, 900));
        const andando = api.samples;
        const movido = { x: api.player.position.x, z: api.player.position.z };

        api.app.keyboard.release("w");
        await new Promise((r) => setTimeout(r, 1500));
        return { quieto, andando, despues: api.samples, movido };
    });
    ok("andando no se acumula, parado sí",
        moving.quieto > 3 && moving.andando <= 2 && moving.despues > moving.andando,
        JSON.stringify(moving));
    ok("y la tecla mueve al jugador de verdad",
        Math.hypot(moving.movido.x, moving.movido.z) > 0.2, JSON.stringify(moving.movido));

    // La mezcla se ajusta a cuánto se movió la *imagen*, no a si se movió el
    // jugador. La primera versión la fijaba en un tercio mientras hubiera
    // movimiento, y eso emborronaba girar sobre el sitio mientras caminar se
    // veía bien: un paso desplaza una pared de cuatro metros un grado o dos, y
    // un golpe de ratón gira la vista treinta. Promediar tres fotogramas es
    // invisible en el primer caso y una estela en el segundo.
    const blends = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.debug = 0;
        const spin = async (dps) => {
            let stop = false;
            let last = performance.now();
            const seen = [];
            const tick = () => {
                if (stop) return;
                const now = performance.now();
                const dt = Math.min(0.05, (now - last) / 1000);
                last = now;
                api.player.turn(dps * dt, 0);
                seen.push(api.blend);
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
            // Contar fotogramas, no milisegundos. Un segundo y pico daba de
            // sobra con 90 cajas; con 290 y el trazador a resolución completa
            // cabían menos de cuatro fotogramas enteros, y la media salía de
            // una lista vacía.
            const hasta = Date.now() + 15000;
            while (seen.length < 12 && Date.now() < hasta) await new Promise((r) => setTimeout(r, 60));
            stop = true;
            const useful = seen.slice(3);
            if (useful.length === 0) return null;
            return useful.reduce((a, b) => a + b, 0) / useful.length;
        };
        const lento = await spin(20);
        const rapido = await spin(200);
        api.resetAccumulation();
        // Esperar a que haya muestras, en vez de dormir un rato fijo y confiar
        // en que alcancen: con pocas manda MIN_BLEND y la comprobación no dice
        // nada, y cuántas entran en un segundo depende de la máquina y de lo
        // cargada que esté la escena. Dormir 4,5 s bastaba con 90 cajas y se
        // quedaba en 8 muestras con 290.
        const hasta = Date.now() + 25000;
        while (api.samples < 14 && Date.now() < hasta) await new Promise((r) => setTimeout(r, 150));
        // Las dos de un tirón: entre leer una y la otra cabe un fotograma, y
        // entonces la mezcla sería 1/n contra unas muestras que ya son n+1.
        const quieto = api.blend;
        const muestras = api.samples;
        return { lento, rapido, quieto, muestras };
    });
    ok("girar despacio conserva la historia",
        blends.lento > 0.05 && blends.lento < 0.45, JSON.stringify(blends));
    ok("girar rápido la tira entera, que es lo que quita el borrón",
        blends.rapido > 0.95, JSON.stringify(blends));
    // 1/n o 1/(n+1): la mezcla se calcula con el contador de antes de este
    // fotograma, así que cuál de los dos se lee depende de dónde caiga la
    // lectura. Lo que se afirma es que es un promedio, no cuál de los dos.
    ok("y parado vuelve a ser un promedio 1/n",
        blends.quieto < 0.15
        && (Math.abs(blends.quieto - 1 / blends.muestras) < 0.004
            || Math.abs(blends.quieto - 1 / (blends.muestras + 1)) < 0.004),
        JSON.stringify(blends));

    // Muestrear una lámpara por importancia en vez de todas es una
    // optimización estadística: lo que hay que probar no es que sea rápida,
    // sino que converja a lo MISMO. Si no, no es una optimización, es otra
    // imagen más barata.
    const luces = await page.evaluate(async () => {
        const api = window.raptorSalas;
        // Con las lámparas del techo encendidas: por defecto el edificio está a
        // oscuras y la única luz es la linterna, que es una sola y no se
        // sortea, así que no habría nada que muestrear por importancia.
        api.lamps = true;
        api.bounces = 3;
        api.debug = 0;
        api.player.pitch = -4;
        // Sin la figura: esto mide lo que cuesta una muestra de luz, y la
        // figura son tres cajas más por rayo en los dos lados de la
        // comparación — un costo fijo que achica la proporción y la vuelve
        // sobre otra cosa.
        const cazandoAntes = api.presences;
        api.presences = false;
        const medir = async (k) => {
            api.setLightSamples(k);
            const hasta = Date.now() + 60000;
            while (api.samples < 90 && Date.now() < hasta) await new Promise((r) => setTimeout(r, 150));
            const px = api.readTarget();
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
            const t0 = performance.now();
            const n0 = api.samples;
            await new Promise((r) => setTimeout(r, 2500));
            return {
                media: sum / (px.length / 4),
                fps: (api.samples - n0) / ((performance.now() - t0) / 1000),
            };
        };
        // Una primera medida descartada. Las dos que se comparan tienen que
        // salir de la misma máquina caliente: medido, repetir la MISMA lectura
        // dos veces da un 0,01 % de diferencia, pero la primera después de
        // montar la escena se desvía hasta un 3 %. Comparar la primera contra
        // la segunda es comparar el arranque en frío con el régimen.
        await medir(1);
        const una = await medir(1);
        const varias = await medir(4);
        api.setLightSamples(null);
        api.lamps = false;
        api.presences = cazandoAntes;
        return { una, varias };
    });
    const sesgo = Math.abs(luces.una.media - luces.varias.media) / luces.varias.media;
    ok("una lámpara por importancia converge a lo mismo que cuatro",
        sesgo < 0.02,
        `brillo ${luces.una.media.toFixed(4)} con una contra ${luces.varias.media.toFixed(4)} con cuatro `
        + `— ${(sesgo * 100).toFixed(2)} % de diferencia`);
    ok("y cuesta bastante menos por fotograma",
        luces.una.fps > luces.varias.fps * 1.4,
        `${luces.una.fps.toFixed(1)} fps con una contra ${luces.varias.fps.toFixed(1)} con cuatro `
        + `(${(luces.una.fps / luces.varias.fps).toFixed(2)}×)`);

    // La linterna. El edificio está a oscuras, así que lo que hay que probar es
    // que la luz esté donde apunta y no en otro sitio.
    const linterna = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.lamps = false;
        api.bounces = 2;
        api.debug = 0;
        api.denoise = false;
        const medio = api.world.middle;
        api.player.position.x = medio.x;
        api.player.position.z = medio.z;
        api.player.pitch = 0;

        const mirar = async (yaw, potencia) => {
            api.player.yaw = yaw;
            api.torchPower = potencia;
            await new Promise((r) => setTimeout(r, 2600));
            const px = api.readShown();
            const [w, h] = api.traceSize;
            // El centro del cuadro es donde apunta el haz; las esquinas están
            // fuera de él por construcción, con un cono de 27 grados.
            let centro = 0;
            let nCentro = 0;
            let borde = 0;
            let nBorde = 0;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const i = (y * w + x) * 4;
                    const v = px[i] + px[i + 1] + px[i + 2];
                    const dx = (x / w - 0.5) * 2;
                    const dy = (y / h - 0.5) * 2;
                    const r = Math.hypot(dx, dy);
                    if (r < 0.18) { centro += v; nCentro++; }
                    else if (r > 0.92) { borde += v; nBorde++; }
                }
            }
            return { centro: centro / nCentro, borde: borde / nBorde };
        };

        const encendida = await mirar(40, 14);
        const apagada = await mirar(40, 0);
        const otraPared = await mirar(220, 14);
        api.torchPower = 14;
        api.denoise = true;
        return { encendida, apagada, otraPared };
    });

    ok("la linterna alumbra donde apunta y no fuera del haz",
        linterna.encendida.centro > linterna.encendida.borde * 4,
        `centro ${linterna.encendida.centro.toFixed(3)} contra borde `
        + `${linterna.encendida.borde.toFixed(3)} `
        + `(${(linterna.encendida.centro / Math.max(linterna.encendida.borde, 1e-6)).toFixed(1)}×)`);
    // No es cero, y no debería serlo: queda la luz de ambiente del cielo y lo
    // que ésta rebota, que es lo que hace que una habitación apagada se lea
    // como una habitación y no como un agujero. Lo que se afirma es que es
    // oscuridad —un orden de magnitud por debajo, y poco en absoluto— no que
    // sea negro.
    ok("y apagada queda la penumbra del ambiente, nada más",
        linterna.apagada.centro < 0.1
        && linterna.apagada.centro < linterna.encendida.centro / 10,
        `centro ${linterna.apagada.centro.toFixed(4)} apagada contra `
        + `${linterna.encendida.centro.toFixed(3)} encendida `
        + `(${(linterna.encendida.centro / linterna.apagada.centro).toFixed(0)}× más oscuro)`);
    // Va con el jugador: mirando a otra pared, el haz la alumbra a ella. Si
    // fuera una luz fija del edificio, girarse la dejaría atrás.
    ok("y va con vos: mirando a otro lado, alumbra el otro lado",
        linterna.otraPared.centro > linterna.otraPared.borde * 4,
        `centro ${linterna.otraPared.centro.toFixed(3)} contra borde `
        + `${linterna.otraPared.borde.toFixed(3)}`);

    // Los ajustes caben en la pantalla. Esto lo he roto dos veces del mismo
    // modo: la columna del valor impreso tenía 34 px, buena para "100" y para
    // nada más, y cada vez que un deslizador pasó a imprimir palabras —"sin
    // tope", "mientras apretás", el nombre de la tarjeta gráfica— el texto se
    // iba por el borde derecho sin que nada lo indicara. Ni rompe, ni avisa, ni
    // sale en una captura recortada: solo desaparece.
    const panel = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.toggleSettings(true);
        await new Promise((r) => setTimeout(r, 300));
        const caja = document.querySelector(".settings");
        const r = caja.getBoundingClientRect();
        const fuera = [...caja.querySelectorAll(".val, .kv .v")]
            .filter((v) => v.getBoundingClientRect().right > window.innerWidth + 1)
            .map((v) => v.textContent.trim());
        api.toggleSettings(false);
        return { der: Math.round(r.right), ventana: window.innerWidth, fuera, filas: caja.querySelectorAll(".val, .kv .v").length };
    });
    ok("el panel de ajustes cabe entero en la pantalla",
        panel.fuera.length === 0 && panel.der <= panel.ventana,
        `${panel.filas} valores, ninguno fuera; borde derecho en ${panel.der} de ${panel.ventana}`
        + (panel.fuera.length ? ` · se salen: ${panel.fuera.join(" / ")}` : ""));

    // Lo que costaba un fotograma dependía de la densidad de la pantalla. La
    // resolución de trazado era un porcentaje del búfer del lienzo, y ese búfer
    // ya viene multiplicado por el devicePixelRatio: el mismo "50 %" eran 84
    // mil píxeles en una ventana chica y 1,44 millones en una retina a pantalla
    // completa. Diecisiete veces más trabajo sin que nada en la interfaz lo
    // dijera. Ahora se pide una altura en píxeles de verdad, así que dos
    // pantallas con la misma ventana cuestan lo mismo.
    const densidad = await page.evaluate(() => {
        const api = window.raptorSalas;
        api.setScale(3);                       // 360p a mano, sin automático
        return { alto: api.traceHeight, traza: api.traceSize.slice(), lienzo: api.app.canvas.height };
    });
    const otra = await (async () => {
        const { page: dos } = await open("salas.html",
            { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 3 });
        await dos.waitForFunction(() => !!window.raptorSalas, { timeout: 25000 });
        const r = await dos.evaluate(() => {
            const api = window.raptorSalas;
            api.setScale(3);
            return { alto: api.traceHeight, traza: api.traceSize.slice(), lienzo: api.app.canvas.height };
        });
        await dos.close();
        return r;
    })();

    ok("lo que cuesta un fotograma no depende de la densidad de la pantalla",
        densidad.traza[0] === otra.traza[0] && densidad.traza[1] === otra.traza[1],
        `la misma ventana de 1280×900 a densidad 1 y a densidad 3: traza `
        + `${densidad.traza.join("×")} contra ${otra.traza.join("×")}, aunque el búfer del `
        + `lienzo pase de ${densidad.lienzo} a ${otra.lienzo} px de alto`);

    // Y el automático: medir en vez de preguntar qué GPU hay debajo. Aquí
    // debajo hay un rasterizador por software, así que tiene que bajar.
    const auto = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.setScale(-1);                      // devolverlo a automático
        const arranque = api.traceHeight;
        await new Promise((r) => setTimeout(r, 9000));
        return { arranque, despues: api.traceHeight, sigueAuto: api.autoScale };
    });
    ok("el automático baja la resolución cuando la máquina no da",
        auto.sigueAuto && auto.despues < auto.arranque,
        `de ${auto.arranque}p a ${auto.despues}p sobre ${rendererName} en 9 s`);

    // El fogonazo y la bengala. Lo que las separa es qué pasa cuando soltás:
    // el fogonazo se va contigo y la bengala se queda.
    const destello = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.lamps = false;
        api.denoise = false;
        api.bounces = 3;
        api.debug = 0;
        api.clearFlares();
        api.torchHold = true;      // la única prueba que enciende el mecanismo
        api.flashing = false;
        const medio = api.world.middle;
        api.player.position.x = medio.x;
        api.player.position.z = medio.z;
        api.player.yaw = 40;
        api.player.pitch = -4;

        const brillo = async () => {
            api.resetAccumulation();
            await new Promise((r) => setTimeout(r, 3500));
            const px = api.readShown();
            let suma = 0;
            for (let i = 0; i < px.length; i += 4) suma += px[i] + px[i + 1] + px[i + 2];
            return suma / (px.length / 4);
        };

        const sueltaAntes = await brillo();
        api.flashing = true;
        const apretada = await brillo();
        api.flashing = false;
        const sueltaDespues = await brillo();
        const disparo = api.fireFlare();
        const conBengala = await brillo();

        api.clearFlares();
        api.denoise = true;
        api.torchHold = false;     // y lo deja como lo encontró
        return { sueltaAntes, apretada, sueltaDespues, disparo, conBengala };
    });

    ok("el fogonazo dura lo que se aprieta, y ni un fotograma más",
        destello.apretada > destello.sueltaAntes * 20 && destello.sueltaDespues < destello.apretada / 20,
        `suelta ${destello.sueltaAntes.toFixed(5)} · apretada ${destello.apretada.toFixed(4)} · `
        + `al soltar ${destello.sueltaDespues.toFixed(5)}`);
    ok("y la bengala alumbra la sala con la linterna apagada",
        destello.disparo === true && destello.conBengala > destello.sueltaDespues * 20,
        `con la linterna suelta: ${destello.sueltaDespues.toFixed(5)} sin bengala contra `
        + `${destello.conBengala.toFixed(4)} con una clavada`);

    // ------------------------------------------------------------------
    // La ráfaga, dentro del trazador.
    //
    // Lo que se comprueba aquí no es que se vea bonita: es que una chispa
    // emite en redondo. El muestreo de luces de esta demo estaba escrito para
    // paneles de techo, que miran hacia abajo, y la fórmula lleva el coseno en
    // el eje Y metido a mano. Una chispa que hereda esa regla alumbra lo que
    // tiene debajo y nada más, y el resultado —una luz flotando en una sala
    // medio a oscuras— parece una decisión artística y no un fallo.
    const rafaga = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const dentro = api.player.position;
        const pose = { x: dentro.x, z: dentro.z, yaw: api.player.yaw, pitch: api.player.pitch };
        api.clearFlares();
        api.clearBurst();
        const antes = { lamps: api.lamps, denoise: api.denoise };
        api.torchHold = true;      // linterna apagada: la única luz es la ráfaga
        api.lamps = false;

        const mirar = async (pitch, ms) => {
            api.player.pitch = pitch;
            api.resetAccumulation();
            await espera(ms);
            const px = api.readShown();
            let s = 0;
            for (let k = 0; k < px.length; k += 4) s += px[k] + px[k + 1] + px[k + 2];
            return s / (px.length / 4);
        };

        // Al suelo. Lo que hace válido lo que viene después es que TODAS las
        // chispas queden por debajo del techo que se va a medir: alumbrarlo
        // desde abajo es exactamente emitir hacia arriba. Umbrales inventados
        // no valen —probé 2,4 m y una chispa rebotó en el suelo y lo pasó— y
        // el techo de verdad sí: una chispa no puede estar dentro de él, así
        // que la desigualdad la garantiza el rebote, no la suerte.
        const px = api.player.position;
        const techo = Math.min(...api.world.boxes
            .filter((b) => b.min.y > 2 && px.x > b.min.x && px.x < b.max.x
                && px.z > b.min.z && px.z < b.max.z)
            .map((b) => b.min.y));
        api.player.pitch = -70;
        api.fireBurst();
        await espera(1200);
        const bajas = api.photons.all.filter((p) => p.pos.y < techo).length;

        // Y ahora al techo. Con la regla del panel esto sería negro.
        const arriba = await mirar(62, 1400);
        const vivas = api.photons.count;

        // Y dejarlo todo como estaba. Una chispa que se queda volando capa el
        // contador de muestras de la siguiente prueba, que entonces mide una
        // media móvil creyendo que mide una media.
        api.clearFlares();
        api.clearBurst();
        api.player.pitch = pose.pitch;
        api.player.yaw = pose.yaw;
        api.torchHold = false;
        api.lamps = antes.lamps;
        api.resetAccumulation();
        return { bajas, arriba, vivas, techo };
    });
    // La ruleta rusa mata caminos al azar y multiplica por 1/q a los que
    // sobreviven. Lo que la hace legítima no es que sea más rápida sino que la
    // esperanza no cambia: q·x/q + (1−q)·0 = x. Esa es la afirmación que hay
    // que comprobar, porque una ruleta mal compensada también va más rápida —
    // y oscurece la imagen, que es un fallo que se ve como una decisión de
    // iluminación.
    const ruleta = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const antes = { rr: api.roulette, lamps: api.lamps, denoise: api.denoise,
            hold: api.torchHold, tope: api.maxSamples };
        api.clearFlares();
        api.clearBurst();
        api.lamps = true;          // con luz de verdad, que es donde se nota
        api.torchHold = false;
        api.denoise = 0;           // el filtro taparía justo lo que se mide

        const converger = async (rr) => {
            api.roulette = rr;
            api.resetAccumulation();
            const hasta = Date.now() + 40000;
            while (api.samples < 40 && Date.now() < hasta) {
                await new Promise((r) => setTimeout(r, 150));
            }
            const px = api.readShown();
            let s = 0;
            for (let k = 0; k < px.length; k += 4) s += px[k] + px[k + 1] + px[k + 2];
            return { brillo: s / (px.length / 4), muestras: api.samples };
        };

        // Igual que arriba: la primera lectura tras montar la escena no sirve
        // para comparar contra nada, así que se tira.
        await converger(false);
        const sin = await converger(false);
        const con = await converger(true);

        api.roulette = antes.rr; api.lamps = antes.lamps;
        api.denoise = antes.denoise; api.torchHold = antes.hold;
        api.maxSamples = antes.tope;
        api.resetAccumulation();
        return { sin, con };
    });
    const desvio = Math.abs(ruleta.con.brillo - ruleta.sin.brillo) / ruleta.sin.brillo;
    // Que la figura esté de verdad en la escena, y no sólo en la lógica. Va por
    // uniformes y no por la textura de la escena ni por la rejilla, así que es
    // justo el tipo de cosa que puede "funcionar" en el JS y no existir para
    // el trazador — y eso, a oscuras, no se nota nunca.
    const figura = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { presences: api.presences, lamps: api.lamps, hold: api.torchHold,
            debug: api.debug, yaw: api.player.yaw, pitch: api.player.pitch };
        api.clearFlares();
        api.clearBurst();
        api.lamps = true;
        api.torchHold = true;      // sin linterna: no debe llamarla a ella
        api.debug = 2;             // vista de albedo: el color crudo, sin luz

        // Apuntar ANTES de la primera toma. Girando la cámara entre las dos,
        // lo que cambia es el encuadre entero y el test lo cuenta como figura:
        // medía 65 % de píxeles distintos y 65 % de deriva, o sea nada.
        const pp = api.player;
        const ojoPrevio = { x: pp.position.x, y: pp.position.y + pp.eyeHeight, z: pp.position.z };
        let hueco = null;
        for (let a = 0; a < 360; a += 12) {
            const rad = a * Math.PI / 180;
            const dd = { x: Math.sin(rad), y: 0, z: Math.cos(rad) };
            const g = api.castRay(api.world.boxes, ojoPrevio, dd, 40);
            const libre = g ? g.t : 40;
            if (!hueco || libre > hueco.libre) hueco = { libre, a, dir: dd };
        }
        pp.yaw = hueco.a;
        pp.pitch = 0;

        const albedo = async () => {
            api.resetAccumulation();
            await espera(900);
            return Float32Array.from(api.readShown());
        };

        // Contar un color concreto no sirve: el suelo y el techo de este
        // edificio ya son casi grises, y con un umbral de gris la figura es un
        // cinco por ciento encima de un treinta y ocho que no es ella. Lo que
        // sí es exacto es la diferencia entre la misma vista con y sin: los
        // píxeles que cambian son los que la figura tapa, y no hay nada más
        // en la escena que se mueva entre las dos tomas.
        api.presences = false;
        const sin = await albedo();

        api.presences = true;
        const p = api.player;
        // Ponerla a lo largo de donde ya mira la cámara, lo más cerca que se
        // pueda sin que se vaya sola: a menos de 4,6 m se va, y a diez metros
        // una figura de 42 cm de ancho ocupa tres décimas de la pantalla, que
        // es poco para medir sobre ello. El umbral de abajo está puesto contra
        // lo que de verdad separa «está» de «no está», y lo que lo garantiza
        // es la deriva: si fuera el encuadre y no ella, también derivaría.
        const d = Math.min(6.5, Math.max(6, hueco.libre * 0.6));
        // Clavada: lo que define a estas cosas es que se van cuando las mirás,
        // y para medir si está en la escena hay que mirarla.
        api.shades.place({ x: p.position.x + hueco.dir.x * d, z: p.position.z + hueco.dir.z * d },
            { x: p.position.x, z: p.position.z }, { pin: true });
        const con = await albedo();

        let cambiados = 0;
        const total = sin.length / 4;
        for (let k = 0; k < sin.length; k += 4) {
            if (Math.abs(sin[k] - con[k]) > 0.02
                || Math.abs(sin[k + 1] - con[k + 1]) > 0.02
                || Math.abs(sin[k + 2] - con[k + 2]) > 0.02) cambiados++;
        }

        // Y la vuelta: quitarla tiene que devolver la imagen de antes. Sin
        // esto, un cambio de cualquier otra cosa entre las dos tomas contaría
        // como figura y el test afirmaría algo que no miró.
        api.presences = false;
        const otraVez = await albedo();
        let deriva = 0;
        for (let k = 0; k < sin.length; k += 4) {
            if (Math.abs(sin[k] - otraVez[k]) > 0.02) deriva++;
        }

        api.presences = antes.presences;
        api.lamps = antes.lamps; api.torchHold = antes.hold; api.debug = antes.debug;
        api.player.yaw = antes.yaw; api.player.pitch = antes.pitch;
        api.resetAccumulation();
        return {
            cambioPct: (100 * cambiados) / total,
            derivaPct: (100 * deriva) / total,
            puestaA: d,
        };
    });
    ok("la figura está en la escena del trazador, no sólo en la lógica",
        figura.cambioPct > 0.4 && figura.derivaPct < 0.05,
        `tapa el ${figura.cambioPct.toFixed(1)} % de la pantalla puesta a `
        + `${figura.puestaA.toFixed(1)} m, y al quitarla la imagen vuelve a la de antes `
        + `(${figura.derivaPct.toFixed(2)} % de deriva, que es lo que mide si el test mira algo)`);

    // Y que se la vea a oscuras. Sin brillo propio es invisible hasta que la
    // tenés encima: el haz de la linterna no llega a veinte metros, así que
    // una figura que sólo refleja luz es una figura que nadie ve venir.
    //
    // La colocación va por castRay y no "a tantos metros al frente". Ponerla a
    // ojo me costó una tarde: a cinco metros en la dirección de la vista había
    // una pared a cuatro, así que medía cero y lo leí como que el brillo no
    // se renderizaba. Lo que estaba mal era dónde la puse.
    const brillo = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { escala: api.scaleIndex, auto: api.autoScale, reb: api.bounces,
            den: api.denoise, lamps: api.lamps, hold: api.torchHold, caza: api.presences };
        api.autoScale = false; api.scaleIndex = 0; api.bounces = 2; api.denoise = 0;
        api.lamps = false; api.torchHold = true; api.flashing = false;   // linterna APAGADA
        api.clearFlares(); api.clearBurst();

        const stats = () => {
            const px = api.readShown();
            const [w, h] = api.traceSize;
            let pico = 0;
            let sobre = 0;
            let fuertes = 0;
            const n = w * h;
            for (let i = 0; i < n * 4; i += 4) {
                const l = (px[i] + px[i + 1] + px[i + 2]) / 3;
                if (l > pico) pico = l;
                if (l > 0.004) sobre++;
                if (l > 0.5) fuertes++;
            }
            return { pico, pct: (100 * sobre) / n, fuertes };
        };

        // Apuntar ANTES de la toma de control, no entre las dos: lo que cambia
        // al girar es el encuadre entero, y entonces las dos tomas no se
        // pueden comparar con nada.
        const p = api.player;
        const ojo = { x: p.position.x, y: p.position.y + p.eyeHeight, z: p.position.z };
        let mejor = null;
        for (let a = 0; a < 360; a += 12) {
            const rad = a * Math.PI / 180;
            const dd = { x: Math.sin(rad), y: 0, z: Math.cos(rad) };
            const g = api.castRay(api.world.boxes, ojo, dd, 40);
            const libre = g ? g.t : 40;
            if (!mejor || libre > mejor.libre) mejor = { libre, a, dir: dd };
        }
        p.yaw = mejor.a;
        p.pitch = 0;

        api.presences = false;
        api.resetAccumulation();
        await espera(2200);
        const vacia = stats();

        api.presences = true;
        const lejos = Math.min(14, Math.max(6, mejor.libre * 0.6));
        api.shades.place({ x: p.position.x + mejor.dir.x * lejos, z: p.position.z + mejor.dir.z * lejos },
            { x: p.position.x, z: p.position.z }, { pin: true });
        await espera(300);
        api.resetAccumulation();
        await espera(2200);
        const conElla = stats();

        api.presences = antes.caza;
        api.scaleIndex = antes.escala; api.autoScale = antes.auto; api.bounces = antes.reb;
        api.denoise = antes.den; api.lamps = antes.lamps; api.torchHold = antes.hold;
        api.resetAccumulation();
        return { vacia, conElla, lejos };
    });
    // Lo que se ve de ella a oscuras son LOS OJOS, no el cuerpo. El cuerpo es
    // casi negro a propósito, así que contar «cuánta pantalla ocupa» mide lo
    // que justamente no tiene que verse. Lo que la delata es un pico brillante
    // donde el cuarto vacío no tiene ninguno.
    ok("se le ven los ojos a oscuras, sin apuntarle con nada",
        brillo.conElla.pico > brillo.vacia.pico * 8
        && brillo.conElla.fuertes > 0 && brillo.vacia.fuertes === 0,
        `en una sala apagada, a ${brillo.lejos.toFixed(1)} m: pico de `
        + `${brillo.conElla.pico.toFixed(3)} contra ${brillo.vacia.pico.toFixed(4)} del cuarto `
        + `vacío (${(brillo.conElla.pico / Math.max(brillo.vacia.pico, 1e-6)).toFixed(0)}×), `
        + `y ${brillo.conElla.fuertes} píxeles encendidos donde antes no había ninguno`);

    // Y la prueba que faltaba desde el principio: el modo ENTERO, en la página
    // de verdad. Todo lo demás de la figura se probaba con el módulo suelto, y
    // por eso "nunca apareció" sobrevivió dos rondas de arreglos: cada pieza
    // estaba bien y el conjunto no llegaba. Lo que afirma ahora es la regla
    // entera de esta versión: girarte hacia una la echa, y es lo único que se
    // puede hacer con ellas.
    const mirado = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { escala: api.scaleIndex, auto: api.autoScale, reb: api.bounces,
            den: api.denoise, lamps: api.lamps, hold: api.torchHold };
        api.autoScale = false; api.scaleIndex = 0; api.bounces = 1; api.denoise = 0;
        api.lamps = false; api.torchHold = true;
        api.clearFlares(); api.clearBurst();
        api.presences = true;

        // Una puesta justo delante, y la cámara girada hacia ella.
        const p = api.player;
        const ojo = { x: p.position.x, z: p.position.z };
        const alto = { x: p.position.x, y: p.position.y + p.eyeHeight, z: p.position.z };
        // Buscar hueco: a menos de 4,6 m se va sola y lo que se mediría es
        // eso. Y si la metés dentro de una pared no hay línea de vista, así
        // que el test espera a que se canse —que también se va, pero por otra
        // razón— y las dos cosas se ven igual desde fuera.
        let mejor = null;
        for (let a = 0; a < 360; a += 12) {
            const rad = a * Math.PI / 180;
            const dd = { x: Math.sin(rad), y: 0, z: Math.cos(rad) };
            const g = api.castRay(api.world.boxes, alto, dd, 40);
            const libre = g ? g.t : 40;
            if (!mejor || libre > mejor.libre) mejor = { libre, a, dir: dd };
        }
        const lejos = Math.min(12, Math.max(6, mejor.libre * 0.6));
        p.yaw = mejor.a;
        p.pitch = 0;
        const s = api.shades.place(
            { x: ojo.x + mejor.dir.x * lejos, z: ojo.z + mejor.dir.z * lejos }, ojo);

        let seFue = false;
        let esperado = 0;
        while (!seFue && esperado < 60000) {
            await espera(120);
            esperado += 120;
            if (!s.out) seFue = true;
        }
        // Leer la cuenta ANTES de apagar el modo: apagarlo llama a forget(),
        // que la pone a cero. El test decía «0 echadas» de una que se acababa
        // de ir justo por eso.
        const echadas = api.shades.timesLit;
        api.presences = false;
        api.scaleIndex = antes.escala; api.autoScale = antes.auto; api.bounces = antes.reb;
        api.denoise = antes.den; api.lamps = antes.lamps; api.torchHold = antes.hold;
        api.resetAccumulation();
        return { seFue, lejos, esperado, echadas, hueco: mejor.libre };
    });
    ok("girarte hacia una presencia la echa, en la página de verdad",
        mirado.seFue && mirado.echadas > 0,
        `a ${mirado.lejos.toFixed(1)} m en un hueco de ${mirado.hueco.toFixed(1)} m, `
        + `mirándola de frente se fue antes de `
        + `${(mirado.esperado / 1000).toFixed(1)} s de reloj (${mirado.echadas} echadas)`);

    ok("la ruleta rusa no cambia la imagen a la que converge",
        ruleta.sin.muestras >= 40 && ruleta.con.muestras >= 40 && desvio < 0.02,
        `${ruleta.sin.brillo.toFixed(4)} sin ruleta contra ${ruleta.con.brillo.toFixed(4)} con ella, `
        + `con ${ruleta.sin.muestras} y ${ruleta.con.muestras} muestras: difieren un `
        + `${(100 * desvio).toFixed(2)} %`);

    ok("una chispa alumbra en todas las direcciones, no sólo hacia abajo",
        rafaga.bajas === rafaga.vivas && rafaga.vivas > 0 && rafaga.arriba > 0.002,
        `las ${rafaga.bajas} chispas por debajo del techo de la sala (${rafaga.techo.toFixed(2)} m) `
        + `y ese techo a ${rafaga.arriba.toFixed(4)} (con la regla del panel sería exactamente 0)`);

    // Y el punto de arquitectura: el halo se dibuja DESPUÉS del quitarruidos.
    // Dentro, el filtro —que se guía por normales y profundidad— ve una pared
    // lisa, decide que todos esos píxeles son el mismo píxel y reparte el
    // núcleo por la pared entera. Repartir no es un fallo suyo: es su trabajo.
    // Lo que no tiene ruido no tiene por qué pasar por él.
    const previo = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const antes = { denoise: api.denoise, yaw: api.player.yaw, pitch: api.player.pitch };
        api.clearFlares();
        api.clearBurst();
        api.torchHold = true;
        api.denoise = 1;           // el filtro a tope, que es el caso malo
        api.player.pitch = -4;
        api.fireBurst();
        await new Promise((r) => setTimeout(r, 1400));
        return antes;
    });
    // La imagen final no se puede leer desde la página: un canvas de WebGL sin
    // preserveDrawingBuffer se vacía al componer, y tanto readPixels como
    // drawImage devuelven ceros. La captura de Playwright sí la ve, así que se
    // la devuelvo a la página, que es donde hay un decodificador de PNG.
    const foto = (await page.screenshot()).toString("base64");
    const nitidez = await page.evaluate(async ({ b64, antes }) => {
        const api = window.raptorSalas;
        const bmp = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
        const c = document.createElement("canvas");
        c.width = bmp.width; c.height = bmp.height;
        const ctx = c.getContext("2d");
        ctx.drawImage(bmp, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let suma = 0, nucleo = 0; const n = d.length / 4;
        for (let k = 0; k < d.length; k += 4) {
            const l = (d[k] + d[k + 1] + d[k + 2]) / 3;
            suma += l;
            if (l > 200) nucleo++;
        }
        const vivas = api.photons.count;
        api.clearFlares();
        api.clearBurst();
        api.denoise = antes.denoise;
        api.torchHold = false;
        api.player.yaw = antes.yaw; api.player.pitch = antes.pitch;
        api.resetAccumulation();
        return { medio: suma / n, nucleoPct: (100 * nucleo) / n, vivas };
    }, { b64: foto, antes: previo });
    ok("y las chispas se ven como puntos, no como manchas, con el filtro a tope",
        nitidez.nucleoPct > 0.004 && nitidez.nucleoPct < 4 && nitidez.vivas > 0,
        `${nitidez.nucleoPct.toFixed(3)} % de la pantalla por encima de 200 sobre un fondo de `
        + `${nitidez.medio.toFixed(1)}: núcleos, no una pared lavada`);

    // Y una regla de ritmo: el automático no reacciona a una ráfaga. Cuesta lo
    // mismo que encender las lámparas, pero dura dos segundos y medio; bajar
    // la resolución por eso significa tardar otros cinco en devolverla, así
    // que lo que se ve al disparar es la resolución cayéndose sola.
    const congelada = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { auto: api.autoScale, yaw: api.player.yaw, pitch: api.player.pitch };
        api.clearFlares();
        api.clearBurst();
        api.autoScale = true;

        // Lo que se mide no es que la resolución no cambie —en una máquina ya
        // en el suelo no podría cambiar, y el test pasaría sin probar nada—
        // sino que al automático no se le pregunte mientras vuelan chispas.
        // Primero, que preguntar sí ocurre cuando no las hay.
        const a0 = api.autoSteps;
        await espera(2500);
        const sinRafaga = api.autoSteps - a0;

        api.fireBurst();
        const a1 = api.autoSteps;
        await espera(2500);
        const conRafaga = api.autoSteps - a1;
        const vivas = api.photons.count;

        api.clearBurst();
        api.autoScale = antes.auto;
        api.player.yaw = antes.yaw; api.player.pitch = antes.pitch;
        api.resetAccumulation();
        return { sinRafaga, conRafaga, vivas };
    });
    ok("y al automático no se le pregunta mientras vuelan chispas",
        congelada.sinRafaga > 0 && congelada.conRafaga === 0 && congelada.vivas > 0,
        `${congelada.sinRafaga} consultas en 2,5 s quieto y ${congelada.conRafaga} con `
        + `${congelada.vivas} chispas volando`);

    // Y lo que de verdad la separa de un efecto: que siga ahí cuando vuelvas.
    // Una bengala no sale del hash como todo lo demás, porque no se deduce de
    // dónde estás sino de lo que hiciste, así que es lo único de este edificio
    // que podría perderse al rearmar la ventana.
    const sembrada = await page.evaluate(() => {
        const api = window.raptorSalas;
        api.clearFlares();
        const casa = { ...api.windowCell };
        api.fireFlare();
        const puesta = JSON.parse(JSON.stringify(api.flares[0].min));
        // Se busca LA bengala por su sitio, no «algo que brilla». Desde que
        // cada sala tiene su llave, el piloto de la llave brilla en todas las
        // ventanas, así que «algo brilla» es cierto siempre y este test pasó a
        // afirmar algo que ya no miraba.
        const estaAhi = () => api.world.boxes.some((b) =>
            Math.abs(b.min.x - puesta.x) < 1e-9
            && Math.abs(b.min.y - puesta.y) < 1e-9
            && Math.abs(b.min.z - puesta.z) < 1e-9
            && b.emissive[0] > 1);
        const brillaAlPrincipio = estaAhi();

        api.rebuildWorld({ c: casa.c + 9, r: casa.r + 7 });
        const lejosEnLaEscena = estaAhi();
        const lejosEnLaLista = api.flares.length;

        api.rebuildWorld(casa);
        const vuelta = api.flares[0] ? JSON.parse(JSON.stringify(api.flares[0].min)) : null;
        const brillaAlVolver = estaAhi();

        // Y que diez no revienten el presupuesto de cajas del shader.
        let peor = api.world.boxes.length;
        for (let i = 0; i < 14; i++) {
            api.player.yaw = i * 26;
            api.player.pitch = (i % 5) * 7 - 14;
            api.fireFlare();
            peor = Math.max(peor, api.world.boxes.length);
        }
        const puestas = api.flares.length;
        api.clearFlares();
        // Y devolver la cámara donde estaba. El bucle de arriba la deja
        // mirando a donde cayó el último disparo, y lo que sigue mide ruido
        // sobre lo que hay en cuadro: otra pose es otra medida.
        api.player.yaw = 40;
        api.player.pitch = -4;
        api.resetAccumulation();
        return {
            brillaAlPrincipio, lejosEnLaEscena, lejosEnLaLista, brillaAlVolver, puestas, peor,
            mismoSitio: vuelta !== null
                && Math.abs(vuelta.x - puesta.x) < 1e-12
                && Math.abs(vuelta.y - puesta.y) < 1e-12
                && Math.abs(vuelta.z - puesta.z) < 1e-12,
        };
    });

    ok("la bengala se queda donde cayó, y sigue ahí cuando volvés",
        sembrada.brillaAlPrincipio && !sembrada.lejosEnLaEscena
        && sembrada.lejosEnLaLista === 1 && sembrada.brillaAlVolver && sembrada.mismoSitio,
        `en la ventana al ponerla · fuera de la escena a 9 celdas pero sin perderse `
        + `(${sembrada.lejosEnLaLista} en la lista) · de vuelta en las mismas coordenadas`);
    ok("y diez bengalas no revientan el presupuesto de cajas",
        sembrada.puestas === 10 && sembrada.peor < 384,
        `${sembrada.puestas} bengalas como mucho · peor ventana ${sembrada.peor} cajas de 384`);

    // El tope de muestras. Sin tope, quedarse quieto converge para siempre;
    // con tope en 1, cada fotograma es una muestra nueva y se ve lo que de
    // verdad sale de una sola.
    const tope = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.debug = 0;
        api.denoise = false;
        api.smoothing = 1;
        const probar = async (n) => {
            api.maxSamples = n;
            await new Promise((r) => setTimeout(r, 4000));
            const px = api.readShown();
            const [w, h] = api.traceSize;
            const v = (x, y) => { const i = (y * w + x) * 4; return px[i] + px[i + 1] + px[i + 2]; };
            let aspereza = 0;
            let pares = 0;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x + 1 < w; x++) { aspereza += Math.abs(v(x, y) - v(x + 1, y)); pares++; }
            }
            return { muestras: api.samples, aspereza: aspereza / pares };
        };
        const una = await probar(1);
        const cuatro = await probar(4);
        const sinTope = await probar(Infinity);
        api.denoise = true;
        return { una, cuatro, sinTope };
    });

    ok("el tope de muestras para el contador donde se le dice",
        tope.una.muestras === 1 && tope.cuatro.muestras === 4 && tope.sinTope.muestras > 10,
        `tope 1 → ${tope.una.muestras} · tope 4 → ${tope.cuatro.muestras} · `
        + `sin tope → ${tope.sinTope.muestras} tras los mismos 4 s`);
    // Y el tope es de verdad un tope sobre lo que se promedia, no solo sobre lo
    // que dice el contador: con menos muestras promediadas hay más ruido.
    ok("y con él se promedia menos, así que se ve más ruido",
        tope.una.aspereza > tope.cuatro.aspereza
        && tope.cuatro.aspereza > tope.sinTope.aspereza,
        `ruido: ${tope.una.aspereza.toFixed(4)} con 1 · ${tope.cuatro.aspereza.toFixed(4)} con 4 · `
        + `${tope.sinTope.aspereza.toFixed(4)} sin tope`);

    // Apuntar la linterna a un espejo. Un espejo perfecto no dispersa nada, así
    // que con el haz encima no hay NINGUNA superficie con luz directa en la
    // sala, y el camino que sí lleva la luz —linterna, espejo, pared— tiene un
    // espejo en medio, que es justo lo que el muestreo directo no puede
    // recorrer. El resultado era negro absoluto: 0,0000055 de brillo medio.
    const espejo = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.lamps = false;
        api.denoise = false;
        api.bounces = 4;
        api.debug = 0;
        // Una ventana que tiene un espejo de pared entera, puesta a mano para
        // que la prueba no dependa de dónde haya paseado el jugador.
        api.rebuildWorld({ c: -3, r: 4 });
        const paredes = api.world.boxes.filter((b) => b.material === api.MATERIAL.MIRROR
            && b.max.y - b.min.y > 2);
        if (paredes.length === 0) return { sinEspejo: true };
        const b = paredes[0];
        const cx = (b.min.x + b.max.x) / 2;
        const cz = (b.min.z + b.max.z) / 2;
        const finaEnX = (b.max.x - b.min.x) < (b.max.z - b.min.z);
        const p = api.player;
        if (finaEnX) { p.position.x = cx + 2.6; p.position.z = cz; p.yaw = 270; }
        else { p.position.x = cx; p.position.z = cz + 2.6; p.yaw = 180; }
        p.pitch = 0;

        const brillo = async () => {
            api.resetAccumulation();
            await new Promise((r) => setTimeout(r, 4000));
            const px = api.readShown();
            let suma = 0;
            for (let i = 0; i < px.length; i += 4) suma += px[i] + px[i + 1] + px[i + 2];
            return suma / (px.length / 4);
        };
        api.torchPower = 14;
        const encendida = await brillo();
        api.torchPower = 0;
        const apagada = await brillo();
        api.torchPower = 14;
        api.denoise = true;
        // Devolver el mundo donde estaba. Esta prueba mueve al jugador contra
        // un espejo en una sala a oscuras, y dejarlo ahí le quitaba a la prueba
        // del denoiser todos los bordes que tiene que medir: se quedaba con
        // cero pares y afirmaba cero contra cero.
        api.rebuildWorld({ c: 0, r: 0 });
        const medio = api.world.middle;
        api.player.position.x = medio.x;
        api.player.position.z = medio.z;
        api.player.yaw = 40;
        api.player.pitch = -4;
        api.bounces = 3;
        api.resetAccumulation();
        return { encendida, apagada };
    });

    // Lo que se afirma es que casi todo lo que se ve de frente a un espejo lo
    // pone la linterna. Antes de reflejarla, lo que ponía era el 0,1 % — el
    // resto era la penumbra del ambiente, y la imagen era negra.
    const parteLinterna = espejo.sinEspejo
        ? 0
        : (espejo.encendida - espejo.apagada) / espejo.encendida;
    ok("la linterna alumbra a través de un espejo",
        parteLinterna > 0.8,
        `de frente al espejo pone el ${(parteLinterna * 100).toFixed(1)} % de la luz `
        + `(${espejo.encendida.toFixed(4)} con ella contra ${espejo.apagada.toFixed(6)} sin ella)`);

    // El denoiser. Lo que hay que probar de un filtro guiado no es que suavice
    // —cualquier desenfoque suaviza— sino que suavice el ruido SIN borrar los
    // bordes, que es lo único que lo distingue de estropear la imagen.
    const filtro = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.bounces = 3;
        api.debug = 0;
        api.setLightSamples(null);
        // Con las lámparas del techo encendidas. Lo que se prueba aquí es el
        // filtro, no la iluminación, y a oscuras casi ningún borde geométrico
        // cae dentro del cono de la linterna: la prueba de los bordes se
        // quedaba sin bordes que medir y afirmaba cero contra cero.
        api.lamps = true;
        api.player.yaw = 40;
        api.player.pitch = -4;
        // El PRIMER fotograma tras un reinicio, que es el estado en que está
        // la imagen mientras caminás: el contador vuelve a cero cada fotograma
        // que la cámara se mueve.
        //
        // Antes esto usaba `api.smoothing = 0` para sostener la imagen en una
        // muestra, y eso no es ningún estado del juego: el contador SIGUE
        // subiendo, así que medía la fuerza de filtro de nueve muestras
        // aplicada a una imagen de una. La fuerza depende del contador, así que
        // la diferencia no es cosmética: en ese estado inventado el filtro sale
        // cuatro veces más firme de lo que sale al caminar de verdad.
        const mirar = async (fuerza) => {
            api.denoiseStrength = fuerza;
            api.denoise = fuerza > 0;
            api.resetAccumulation();
            const hasta = Date.now() + 60000;
            while (api.samples < 1 && Date.now() < hasta) {
                await new Promise((r) => setTimeout(r, 30));
            }
            const px = api.readShown();
            const guia = api.readGuide();
            const [w, h] = api.traceSize;
            const color = (x, y) => {
                const i = (y * w + x) * 4;
                return [px[i], px[i + 1], px[i + 2]];
            };
            const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

            let llano = 0;
            let llanos = 0;
            let borde = 0;
            let bordes = 0;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x + 1 < w; x++) {
                    const i = (y * w + x) * 4;
                    const j = (y * w + x + 1) * 4;
                    if (guia[i + 3] < 0 || guia[j + 3] < 0) continue;
                    // ¿Los dos vecinos están en la misma superficie, o hay un
                    // borde geométrico entre ellos? Lo dice la guía, que no
                    // tiene ruido, no el color, que es lo que se está midiendo.
                    const mismaCara = guia[i] * guia[j] + guia[i + 1] * guia[j + 1] + guia[i + 2] * guia[j + 2];
                    const salto = Math.abs(guia[i + 3] - guia[j + 3]);
                    const d = dist(color(x, y), color(x + 1, y));
                    if (mismaCara > 0.99 && salto < 0.05) { llano += d; llanos++; }
                    else if (mismaCara < 0.9 || salto > 0.3) {
                        // Solo bordes con luz encima. El edificio está a
                        // oscuras y la linterna alumbra un cono: un borde fuera
                        // de él no tiene ningún salto de color que preservar,
                        // así que meterlo en la media es afirmar cero contra
                        // cero y llamarlo bordes conservados.
                        const l1 = px[i] + px[i + 1] + px[i + 2];
                        const l2 = px[j] + px[j + 1] + px[j + 2];
                        if (Math.max(l1, l2) < 0.08) continue;
                        borde += d;
                        bordes++;
                    }
                }
            }
            return { llano: llano / Math.max(llanos, 1), borde: borde / Math.max(bordes, 1), llanos, bordes };
        };

        const sin = await mirar(0);
        const con = await mirar(1);
        // Esperar a que la resolución esté asentada antes de empezar a contar.
        // Al moverse la cámara el búfer baja de tamaño y vuelve 0,3 s después de
        // parar, y ese cambio de tamaño OBLIGA a redibujar la guía: es otro
        // búfer. Contar a través de la transición es contar un redibujado que
        // sí hacía falta. (Antes esto no se veía porque `mirar` esperaba 2,5 s y
        // la transición pasaba dentro de esa espera.)
        {
            const hasta = Date.now() + 20000;
            while (api.lowered && Date.now() < hasta) await new Promise((r) => setTimeout(r, 50));
            await new Promise((r) => setTimeout(r, 1200));
        }
        const guiaAntes = api.guideDraws;
        await new Promise((r) => setTimeout(r, 1800));
        const guiaDespues = api.guideDraws;
        api.denoiseStrength = 1;
        api.denoise = true;
        api.lamps = false;
        return { sin, con, guiaAntes, guiaDespues };
    });

    ok("el filtro quita el ruido dentro de una superficie",
        filtro.con.llano < filtro.sin.llano / 3,
        `variación entre vecinos de la misma pared: ${filtro.sin.llano.toFixed(4)} sin filtrar contra `
        + `${filtro.con.llano.toFixed(4)} filtrado (${(filtro.sin.llano / filtro.con.llano).toFixed(1)}× menos), `
        + `sobre ${filtro.sin.llanos} pares`);
    // Lo contrario de lo anterior, y la razón de que el filtro esté guiado: en
    // un borde geométrico —una esquina, un vano— el salto de color tiene que
    // sobrevivir. Un desenfoque a secas lo aplanaría igual que el ruido.
    ok("y deja en pie los bordes, que es lo que lo separa de un desenfoque",
        filtro.sin.bordes > 100 && filtro.con.borde > filtro.sin.borde * 0.5,
        `salto de color en bordes geométricos iluminados: ${filtro.sin.borde.toFixed(4)} sin filtrar `
        + `contra ${filtro.con.borde.toFixed(4)} filtrado, sobre ${filtro.sin.bordes} pares`);
    // Y lo que el filtro tiene que conservar además de los bordes: la textura
    // DENTRO de una misma pared. El relieve de una pared no es ruido, y sin
    // esta prueba el filtro puede aplanarlo sin que nada se queje: la prueba de
    // arriba sólo mira saltos entre caras distintas, y la de quitar el ruido
    // premia precisamente aplanar. Medido, las dos constantes del término de
    // color eran cinco veces más altas de lo que convenía y dejaban pasar un
    // 36 % de la textura real; ahora pasa entre un 48 y un 56 %, que es lo que
    // varía la medida de una corrida a otra. El listón va en el 42 %: entre las
    // dos y a más de una variación de cada una.
    const textura = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const e = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { lamps: api.lamps, den: api.denoise, auto: api.autoScale,
            reb: api.bounces, pres: api.presences, hold: api.torchHold };
        api.clearFlares(); api.clearBurst(); api.presences = false;
        api.lamps = true; api.torchHold = false; api.bounces = 3;
        api.autoScale = false; api.setScale(1);
        api.player.pitch = -3;
        const tomar = async (n) => {
            api.resetAccumulation();
            const h = Date.now() + 120000;
            while (api.samples < n && Date.now() < h) await e(150);
            return { px: Array.from(api.readShown()), n: api.samples };
        };
        const [W, H] = api.traceSize;
        const g = Array.from(api.readGuide());
        // Sólo pares de píxeles que la guía dice que son la MISMA superficie:
        // entre dos paredes distintas el salto de color es dibujo, no textura,
        // y el filtro tiene razón en no tocarlo (eso lo mide la prueba de
        // bordes). Aquí interesa justo lo de dentro.
        const medir = (px) => {
            let s = 0, n = 0;
            for (let y = 0; y < H; y++) {
                for (let x = 0; x < W - 1; x++) {
                    const i = (y * W + x) * 4, j = (y * W + x + 1) * 4;
                    const misma = Math.abs(g[i] - g[j]) + Math.abs(g[i + 1] - g[j + 1])
                        + Math.abs(g[i + 2] - g[j + 2]) < 0.1 && Math.abs(g[i + 3] - g[j + 3]) < 0.05;
                    if (!misma) continue;
                    s += Math.abs(px[i] - px[j]) + Math.abs(px[i + 1] - px[j + 1])
                        + Math.abs(px[i + 2] - px[j + 2]);
                    n += 3;
                }
            }
            return { v: s / Math.max(1, n), pares: n / 3 };
        };
        api.denoise = false;
        const ref = await tomar(140);
        const mRef = medir(ref.px);
        api.denoise = true;
        const cand = await tomar(20);
        const mCand = medir(cand.px);
        api.lamps = antes.lamps; api.denoise = antes.den; api.bounces = antes.reb;
        api.presences = antes.pres; api.torchHold = antes.hold;
        // setScale(-1) es lo que devuelve la automática. No hay `scaleIndex`:
        // leerlo daba undefined, y devolvérselo a setScale dejaba el búfer en
        // NaN y reventaba la prueba siguiente con "ningún formato de textura
        // sirve como destino de render".
        api.setScale(antes.auto ? -1 : 3);
        api.resetAccumulation();
        return { ref: mRef.v, cand: mCand.v, pares: mRef.pares, nRef: ref.n, nCand: cand.n };
    });
    ok("y conserva la textura dentro de una pared, no sólo los bordes",
        textura.pares > 1000 && textura.nRef >= 100 && textura.cand > textura.ref * 0.42,
        `variación dentro de la misma cara: ${textura.ref.toFixed(5)} en una referencia sin `
        + `filtrar de ${textura.nRef} muestras contra ${textura.cand.toFixed(5)} filtrada a `
        + `${textura.nCand} (${(100 * textura.cand / textura.ref).toFixed(0)} % de la textura real), `
        + `sobre ${textura.pares} pares`);
    ok("la guía no se redibuja con la cámara quieta",
        filtro.guiaDespues === filtro.guiaAntes,
        `${filtro.guiaDespues - filtro.guiaAntes} redibujados en 1,8 s parado`);

    // La rejilla es una optimización, así que la prueba que importa no es que
    // sea rápida: es que no cambie nada. Los modos 1 y 3 no tienen azar, así
    // que con rejilla y sin ella tienen que salir idénticos bit a bit.
    const identical = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const grab = async (useGrid, mode) => {
            api.useGrid = useGrid;
            api.debug = mode;
            // Teletransportar al jugador cuenta como movimiento: la resolución
            // baja mientras la cámara se mueve y vuelve 0,3 s después de parar,
            // y volver reasigna los búferes y los deja en negro. Con una espera
            // fija, la PRIMERA lectura tras un salto cae sobre un búfer recién
            // reasignado y la segunda no, así que dos imágenes que tienen que
            // ser idénticas bit a bit no lo son — y lo que falla no es la
            // rejilla, es el momento de mirar.
            //
            // Esperar a que `lowered` sea falso no basta, y por una razón que
            // cuesta ver: justo después del salto el bucle de dibujo todavía no
            // ha corrido, así que `lowered` sigue siendo falso y la espera sale
            // enseguida — la transición pasa DENTRO de los 1800 ms. Lo que no
            // se puede confundir es el contador de muestras: cualquier cosa que
            // reasigne los búferes lo pone a cero, así que exigir tres muestras
            // es exigir tres fotogramas con este tamaño y estos ajustes.
            api.resetAccumulation();
            const hasta = Date.now() + 40000;
            while ((api.samples < 3 || api.lowered) && Date.now() < hasta) {
                await new Promise((r) => setTimeout(r, 50));
            }
            return Array.from(api.readTarget());
        };
        const vistas = [[0, 0, 35], [6, 6, -120], [-7, 7, 90], [0, -6, 180]];
        let peor = 0;
        for (const [x, z, yaw] of vistas) {
            api.player.position.x = x;
            api.player.position.z = z;
            api.player.yaw = yaw;
            for (const mode of [1, 3]) {
                const sin = await grab(false, mode);
                const con = await grab(true, mode);
                for (let i = 0; i < sin.length; i++) {
                    const d = Math.abs(sin[i] - con[i]);
                    if (d > peor) peor = d;
                }
            }
        }
        api.useGrid = true;
        return { peor, vistas: vistas.length };
    });
    ok("la rejilla da exactamente la misma imagen que probarlo todo",
        identical.peor === 0, `mayor diferencia ${identical.peor} en ${identical.vistas} vistas`);

    // Y lo que se gana, medido en cajas probadas por píxel, que no depende del
    // hardware en que se midió.
    const costs = await page.evaluate(async () => {
        const api = window.raptorSalas;
        api.bounces = 3;
        const cost = async (useGrid) => {
            api.useGrid = useGrid;
            api.debug = 6;
            await new Promise((r) => setTimeout(r, 2400));
            const px = api.readTarget();
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) sum += px[i];
            return (sum / (px.length / 4)) * 256;   // el canal está escalado a 256
        };
        const sin = await cost(false);
        const con = await cost(true);
        api.useGrid = true;
        api.debug = 0;
        return { sin, con };
    });
    ok("la rejilla recorta las cajas probadas por rayo",
        costs.con < costs.sin / 3,
        `${costs.sin.toFixed(0)} sin rejilla contra ${costs.con.toFixed(0)} con ella (${(costs.sin / costs.con).toFixed(1)}×)`);

    // El roce de una que aparece lleva SU sitio, y los oídos van con la cámara.
    //
    // Que la panoramización sea correcta lo mide la suite del mezclador, con
    // un contexto offline y una cifra exacta. Lo que falta comprobar es la
    // conexión: que la demo le pase de verdad la posición de la presencia y la
    // de la cámara, y no una constante o la de otro fotograma.
    const situado = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const audio = api.app.audio;
        const playReal = audio.play.bind(audio);
        const oyenteReal = audio.listener.bind(audio);
        const pasos = [];
        let ultimoOyente = null;
        audio.play = (buf, opts = {}) => { if (opts.position) pasos.push(opts.position); return null; };
        audio.listener = (o) => { ultimoOyente = o; return oyenteReal(o); };

        api.presences = true;
        api.shades.forget();          // que tengan que salir de nuevo, y sonar al salir
        const p = api.player;
        api.torchHold = true; api.flashing = false;    // sin luz: que nadie se vaya
        const yawAntes = p.yaw;
        let giroCambio = false;
        const hasta = Date.now() + 180000;
        while (pasos.length < 3 && Date.now() < hasta) await espera(200);
        // Y ahora girando la cabeza: el oyente tiene que seguirla.
        const miradaAntes = ultimoOyente && { ...ultimoOyente.forward };
        p.yaw = yawAntes + 90;
        await espera(400);
        if (miradaAntes && ultimoOyente) {
            giroCambio = Math.abs(ultimoOyente.forward.x - miradaAntes.x) > 0.3
                || Math.abs(ultimoOyente.forward.z - miradaAntes.z) > 0.3;
        }

        // La presencia más cercana al último roce: con tres saliendo por su
        // cuenta, el último sonido es de una de ellas y no se sabe de cuál.
        const ultimo = pasos[pasos.length - 1];
        let q = null;
        if (ultimo) {
            for (const sh of api.shades.shades) {
                if (!sh.out) continue;
                const d = Math.hypot(sh.x - ultimo.x, sh.z - ultimo.z);
                if (!q || d < q.d) q = { x: sh.x, z: sh.z, d };
            }
        }
        const ojo = ultimoOyente ? ultimoOyente.position : null;
        audio.play = playReal;
        audio.listener = oyenteReal;
        p.yaw = yawAntes;
        // Y que CADA roce caiga sobre un borde real del edificio. Contar
        // puntos distintos no servía: desde donde esté parado el jugador puede
        // haber un solo borde a la vista, y entonces diez apariciones legítimas
        // dan un solo punto. Que todos caigan sobre un marco o una esquina que
        // existe es lo que una constante no puede fingir.
        const sobreUnBorde = pasos.every((v) => api.world.perches.some(
            (b) => Math.abs(b.x - v.x) < 0.01 && Math.abs(b.z - v.z) < 0.01));

        return {
            pasos: pasos.length,
            sobreUnBorde,
            distintos: new Set(pasos.map((v) => `${v.x.toFixed(2)},${v.z.toFixed(2)}`)).size,
            // El último paso, donde está ella ahora (anda, así que algo se movió).
            lejosDeElla: ultimo && q ? Math.hypot(ultimo.x - q.x, ultimo.z - q.z) : 999,
            // Y los oídos, en la cabeza del jugador.
            lejosDeTi: ojo ? Math.hypot(ojo.x - p.position.x, ojo.z - p.position.z) : 999,
            alturaOido: ojo ? ojo.y - p.position.y : 0,
            giroCambio,
        };
    });
    ok("el roce de una que aparece suena desde su sitio, y los oídos van con la cámara",
        situado.pasos >= 3 && situado.sobreUnBorde
        && situado.lejosDeElla < 2.4 && situado.lejosDeTi < 0.01
        && situado.alturaOido > 1 && situado.giroCambio,
        `${situado.pasos} roces, todos sobre un marco o una esquina que existe `
        + `(${situado.distintos} sitios distintos), el último a `
        + `${situado.lejosDeElla.toFixed(2)} m de donde está ella · los oídos a `
        + `${situado.lejosDeTi.toFixed(3)} m de vos y ${situado.alturaOido.toFixed(2)} m `
        + `del suelo, y girando la cabeza giran con ella`);

    // La cacería arranca encendida. Estuvo tres rondas apagada detrás del
    // engranaje, en un desplegable, y las tres veces el informe fue «nunca
    // apareció»: en un teléfono nadie abre un panel de ajustes a buscar un
    // modo que no sabe que existe. Un juego que hay que encender es una
    // opción, no un juego.
    //
    // En una página RECIÉN ABIERTA, porque de eso habla. Preguntándoselo a
    // esta, que lleva cuarenta pruebas encima, la respuesta es sobre el estado
    // en que la dejó la última.
    const recien = await open("salas.html");
    await recien.page.waitForFunction(() => !!window.raptorSalas, { timeout: 60000 });
    const arranque = await recien.page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const encendido = api.presences;
        // Y que SALGAN solas, sin que nadie las coloque: lo que falló tres
        // veces no fue la figura, fue que el modo venía apagado.
        //
        // Las cajas se miran como MÁXIMO mientras se espera, no en un instante
        // suelto al final: desde que se van en cuanto las mirás, para cuando
        // termina la espera la que salió puede haberse metido ya, y leer cero
        // en ese momento no dice que no llegara a la escena — dice que se fue,
        // que es justo lo que tiene que hacer.
        const hasta = Date.now() + 60000;
        let masCajas = 0;
        let primeraA = 0;
        const p = api.player.position;
        const mirar = () => {
            masCajas = Math.max(masCajas, api.figureBoxCount);
            const fuera = api.shades.shades.filter((s) => s.out);
            if (!primeraA && fuera.length) {
                primeraA = Math.hypot(fuera[0].x - p.x, fuera[0].z - p.z);
            }
        };
        while (api.shades.timesSeen === 0 && Date.now() < hasta) { mirar(); await espera(120); }
        // Y seguir mirando un rato DESPUÉS de la primera aparición: la cuenta
        // sube en el instante en que empieza a salir, cuando todavía está
        // detrás del marco y no pone ni una caja. Parar ahí leía cero y lo
        // llamaba «no llegó a la escena».
        for (let i = 0; i < 25; i++) { mirar(); await espera(120); }
        return {
            cazando: encendido,
            salieron: api.shades.timesSeen,
            cajas: masCajas,
            naceA: primeraA,
        };
    });
    // Y que la pantalla de entrada hable del juego que hay. La que había
    // describía al bicho que perseguía al jugador —«algo te busca por el ruido
    // de tu luz», «vas a oírla irse»— y ese bicho dejó de existir dos
    // versiones antes. Se quedó porque nadie lee la pantalla de entrada de su
    // propio juego: se la salta a ciegas desde la segunda vez que la abre.
    const portada = await recien.page.evaluate(() => {
        // `.curtain`, no `.over`: `.over` es el cartel del final de partida.
        const t = document.querySelector(".curtain").textContent;
        return {
            texto: t,
            fantasmas: ["te busca por el ruido", "oírla irse", "acaba por soltarte",
                "si les das con la luz", "para dónde correr"].filter((f) => t.includes(f)),
            dice: ["te girás hacia ellas", "canta desde su sitio", "de reojo"]
                .every((f) => t.includes(f)),
        };
    });
    ok("y la pantalla de entrada describe el juego que hay, no el anterior",
        portada.fantasmas.length === 0 && portada.dice,
        portada.fantasmas.length
            ? `sigue hablando de: ${portada.fantasmas.join(", ")}`
            : "ni una frase del bicho que se quitó, y están las tres reglas: "
              + "girarse las echa, de reojo aguantan, y cada una canta desde su sitio");

    await recien.page.close();
    ok("las presencias empiezan encendidas, sin tocar ningún ajuste",
        arranque.cazando && arranque.salieron > 0 && arranque.cajas >= 3
        && arranque.naceA > 6 && arranque.naceA < 22,
        `al cargar ya está encendido: salieron ${arranque.salieron} solas, `
        + `hasta ${arranque.cajas} cajas en la escena a la vez, `
        + `la primera a ${arranque.naceA.toFixed(0)} m`);

    // Una bengala es un emisor de área, y su tamaño decide a la vez lo que
    // alumbra y lo ruidosa que es. A diez centímetros la estimación de luz
    // directa es casi un rayo apuntando a un punto, y la imagen salía con más
    // ruido que dibujo. Eso es lo que se veía como borrón: no es desenfoque,
    // es ruido tapado por el filtro.
    //
    // Se mide el ruido CONTRA EL BRILLO DE LOS MISMOS PÍXELES. Promediando el
    // brillo sobre toda la pantalla y la aspereza sólo sobre lo iluminado, un
    // encuadre con mucho negro hunde el cociente y lo que se mide es hacia
    // dónde miraba la cámara cuando le tocó el turno a esta prueba.
    const bengala = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { escala: api.scaleIndex, auto: api.autoScale, reb: api.bounces,
            den: api.denoise, lamps: api.lamps, caza: api.presences,
            tope: api.maxSamples, yaw: api.player.yaw, pitch: api.player.pitch };
        api.autoScale = false; api.scaleIndex = 0; api.bounces = 2; api.denoise = 0;
        api.lamps = false; api.torchHold = true; api.flashing = false;
        api.presences = false; api.clearBurst(); api.clearFlares();
        api.debug = 0;
        // Otra prueba de esta misma página deja el tope de muestras en uno, y
        // con un tope de uno no se acumula nada: medir el ruido sobre una sola
        // muestra es medir el tope, no la bengala.
        api.maxSamples = Infinity;

        // Mirando a una pared que esté a tiro, como quien tira una bengala.
        const p = api.player;
        p.pitch = 0;
        let elegido = p.yaw;
        for (let a = 0; a < 360; a += 15) {
            const rad = (a * Math.PI) / 180;
            const dir = { x: Math.sin(rad), y: 0, z: Math.cos(rad) };
            const ojo = { x: p.position.x, y: p.position.y + p.eyeHeight, z: p.position.z };
            const golpe = api.castRay(api.world.boxes, ojo, dir, 30);
            const t = golpe ? golpe.t : 30;
            if (t > 2 && t < 7) { elegido = a; break; }
        }
        p.yaw = elegido;

        const mide = () => {
            const px = api.readShown();
            const [w, h] = api.traceSize;
            let luz = 0;
            let aspereza = 0;
            let pares = 0;
            const total = (w - 2) * (h - 2);
            for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                    const k = (y * w + x) * 4;
                    const k2 = (y * w + x + 1) * 4;
                    const l = (px[k] + px[k + 1] + px[k + 2]) / 3;
                    const l2 = (px[k2] + px[k2 + 1] + px[k2 + 2]) / 3;
                    if (l > 0.004 || l2 > 0.004) {
                        luz += (l + l2) / 2;
                        aspereza += Math.abs(l - l2);
                        pares++;
                    }
                }
            }
            return {
                iluminadoPct: (100 * pares) / total,
                brillo: pares > 0 ? luz / pares : 0,
                aspereza: pares > 0 ? aspereza / pares : 0,
            };
        };

        api.resetAccumulation();
        await espera(1600);
        const aOscuras = mide();

        api.fireFlare();
        await espera(400);
        api.resetAccumulation();
        await espera(3000);
        const conBengala = mide();
        const cuantas = api.flares.length;

        api.clearFlares();
        api.maxSamples = antes.tope;
        api.presences = antes.caza;
        api.scaleIndex = antes.escala; api.autoScale = antes.auto; api.bounces = antes.reb;
        api.denoise = antes.den; api.lamps = antes.lamps;
        api.player.yaw = antes.yaw; api.player.pitch = antes.pitch;
        api.resetAccumulation();
        return { aOscuras, conBengala, cuantas };
    });
    const ruidoSobreLuz = bengala.conBengala.aspereza / Math.max(1e-6, bengala.conBengala.brillo);
    ok("una bengala alumbra bastante más de lo que ensucia",
        bengala.cuantas === 1
        && bengala.aOscuras.iluminadoPct < 1
        && bengala.conBengala.iluminadoPct > 20
        && ruidoSobreLuz < 0.6,
        `una sola bengala ilumina el ${bengala.conBengala.iluminadoPct.toFixed(0)} % de la `
        + `pantalla (${bengala.aOscuras.iluminadoPct.toFixed(1)} % a oscuras) con un brillo de `
        + `${bengala.conBengala.brillo.toFixed(4)} y una aspereza de `
        + `${bengala.conBengala.aspereza.toFixed(4)} sobre los mismos píxeles — `
        + `${ruidoSobreLuz.toFixed(2)} veces el brillo`);

    ok("salas: sin errores", errors.length === 0, errors.join(" | "));
    await page.close();

    // --- Las dos mitades, en un teléfono ---
    // Cuatro botones de flecha pueden decir "adelante" pero no "adelante y un
    // poco a la izquierda", y no pueden decir a qué velocidad. Y un disco
    // clavado en una esquina hay que encontrarlo antes de moverse, que a
    // oscuras es mirarte el pulgar en vez de mirar la sala: cada mitad de la
    // pantalla es su propio stick y el centro queda donde pongas el dedo.
    const phone = await open("salas.html", devices["iPhone 12"]);
    await phone.page.waitForFunction(() => !!window.raptorSalas, { timeout: 25000 });
    await phone.page.evaluate(() => { window.raptorSalas.setScale(0); window.raptorSalas.bounces = 1; });
    await phone.page.waitForTimeout(800);

    const mitades = await phone.page.evaluate(() => {
        const stage = document.querySelector("#stage").getBoundingClientRect();
        const zonas = [...document.querySelectorAll(".zone")].map((node) => {
            const box = node.getBoundingClientRect();
            return {
                lado: node.classList.contains("left") ? "izq" : "der",
                visible: getComputedStyle(node).display !== "none",
                dentro: box.left >= stage.left - 1 && box.right <= stage.right + 1
                    && box.bottom <= stage.bottom + 1 && box.top >= stage.top - 1,
                anchoPct: (100 * box.width) / stage.width,
                left: box.left, right: box.right, top: box.top,
            };
        });
        // Y lo que de verdad rompe un juego táctil: que la zona se trague los
        // botones. Un pulgar que apunta a BENGALA no quiere además girar.
        const tapables = [...document.querySelectorAll(".tbtn")].map((b) => {
            const r = b.getBoundingClientRect();
            const encima = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return { texto: b.textContent, suyo: b.contains(encima) || encima === b };
        });
        // Los de arriba —engranaje, pantalla completa— tienen que seguir
        // recibiendo el toque ellos. Sólo los visibles: uno oculto tiene un
        // rectángulo de cero en el origen, y preguntar quién está en (0,0)
        // devuelve cualquier cosa y hace fallar una prueba que no miró nada.
        const gearSuyo = [...document.querySelectorAll("button")]
            .filter((b) => {
                const r = b.getBoundingClientRect();
                return r.width > 8 && r.height > 8 && getComputedStyle(b).display !== "none";
            })
            .every((b) => {
                const r = b.getBoundingClientRect();
                const encima = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return b.contains(encima) || encima === b;
            });
        return { zonas, tapables, gearSuyo, stageTop: stage.top };
    });
    const izq = mitades.zonas.find((z) => z.lado === "izq");
    const der = mitades.zonas.find((z) => z.lado === "der");
    ok("en el teléfono cada mitad de la pantalla es su propio stick",
        mitades.zonas.length === 2
        && mitades.zonas.every((z) => z.visible && z.dentro)
        && Math.abs(izq.anchoPct - 50) < 2 && Math.abs(der.anchoPct - 50) < 2
        && Math.abs(izq.right - der.left) < 2,
        `dos zonas de ${izq.anchoPct.toFixed(0)} % y ${der.anchoPct.toFixed(0)} % que se tocan `
        + `en el medio, dentro del lienzo, y empiezan ${(izq.top - mitades.stageTop).toFixed(0)} px `
        + `por debajo del borde para dejar libre la fila de datos`);

    ok("y los botones siguen por encima de las zonas",
        mitades.tapables.length >= 3 && mitades.tapables.every((b) => b.suyo) && mitades.gearSuyo,
        `${mitades.tapables.length} botones (${mitades.tapables.map((b) => b.texto).join(", ")}) `
        + `reciben el toque ellos y no la zona de debajo`);


    // Arrastra dentro de una mitad. Ya no hay un disco al que apuntar: se
    // toca donde sea de la zona y el centro queda ahí, así que la prueba
    // empieza en el medio de la mitad, que es donde caería un pulgar.
    const dragStick = async (selector, dx, dy) => {
        const box = await phone.page.locator(selector).boundingBox();
        // Al tercio de ancho y al tercio de alto, no en el centro: en la mitad
        // derecha el centro es la columna de botones, que recibe el toque ella
        // —como debe— y entonces lo que se mide es el botón y no la zona.
        const cx = box.x + box.width / 3;
        const cy = box.y + box.height / 3;
        await phone.page.mouse.move(cx, cy);
        await phone.page.mouse.down();
        await phone.page.mouse.move(cx + dx, cy + dy, { steps: 4 });
        await phone.page.waitForTimeout(700);
        const now = await phone.page.evaluate(() => ({
            yaw: window.raptorSalas.player.yaw,
            pos: { ...window.raptorSalas.player.position },
            move: { ...window.raptorSalas.sticks.move },
            look: { ...window.raptorSalas.sticks.look },
        }));
        await phone.page.mouse.up();
        return now;
    };

    const start = await phone.page.evaluate(() => ({
        yaw: window.raptorSalas.player.yaw, pos: { ...window.raptorSalas.player.position },
    }));
    const looked = await dragStick(".zone.right", 44, 0);
    ok("la mitad derecha gira la cámara",
        Math.abs(looked.yaw - start.yaw) > 10 && looked.look.x > 0.5,
        JSON.stringify({ antes: start.yaw, despues: looked.yaw, x: looked.look.x }));

    const walked = await dragStick(".zone.left", 0, -44);
    ok("la mitad izquierda camina",
        Math.hypot(walked.pos.x - start.pos.x, walked.pos.z - start.pos.z) > 0.3 && walked.move.y < -0.5,
        JSON.stringify({ antes: start.pos, despues: walked.pos, y: walked.move.y }));

    // Soltar tiene que devolverlos a cero, o el jugador camina solo.
    await phone.page.waitForTimeout(200);
    const released = await phone.page.evaluate(() => ({
        move: { ...window.raptorSalas.sticks.move }, look: { ...window.raptorSalas.sticks.look },
    }));
    ok("al soltarlos vuelven a cero",
        released.move.x === 0 && released.move.y === 0 && released.look.x === 0 && released.look.y === 0,
        JSON.stringify(released));

    ok("salas en el teléfono: sin errores", phone.errors.length === 0, phone.errors.join(" | "));
    await phone.page.close();
});

// --- Primera persona ------------------------------------------------------

suite("primera persona", async () => {
    const { default: FirstPerson } = await import("../components/controls/firstPerson.js");

    // Mirar: el cabeceo se recorta antes de la vertical, donde la matriz de
    // vista colapsa y el mundo gira entero en un fotograma.
    const player = new FirstPerson({ position: { x: 0, y: 0, z: 0 }, yaw: 0 });
    player.look(0, -10000);
    ok("el cabeceo se recorta antes de la vertical",
        player.pitch === 87, String(player.pitch));
    player.look(0, 20000);
    ok("y por abajo también", player.pitch === -87, String(player.pitch));

    // La derecha del jugador. A yaw 0 mira hacia +Z, y en un sistema a derechas
    // con +Y arriba eso pone +X a su izquierda: la derecha es −X. Equivocar el
    // signo hace que D desplace a la izquierda.
    player.pitch = 0;
    player.yaw = 0;
    const f = player.forward;
    const r = player.right;
    ok("adelante a yaw 0 es +Z", Math.abs(f.z - 1) < 1e-9 && Math.abs(f.x) < 1e-9, JSON.stringify(f));
    ok("la derecha es −X, no +X", r.x < -0.99, JSON.stringify(r));
    ok("adelante y derecha son perpendiculares",
        Math.abs(f.x * r.x + f.z * r.z) < 1e-9);

    // Dos teclas a la vez no pueden ser más rápidas que una.
    const straight = new FirstPerson({ position: { x: 0, y: 0, z: 0 }, speed: 10 });
    straight.update(1, { move: { x: 0, z: 1 }, solids: [] });
    const onlyForward = Math.hypot(straight.position.x, straight.position.z);
    const diagonal = new FirstPerson({ position: { x: 0, y: 0, z: 0 }, speed: 10 });
    diagonal.update(1, { move: { x: 1, z: 1 }, solids: [] });
    const bothKeys = Math.hypot(diagonal.position.x, diagonal.position.z);
    ok("correr en diagonal no es más rápido",
        Math.abs(bothKeys - onlyForward) < 1e-6,
        `recto ${onlyForward.toFixed(3)} · diagonal ${bothKeys.toFixed(3)}`);

    // Colisión: una pared detiene el eje bloqueado y deja pasar el otro, que es
    // lo que significa deslizarse por una pared en vez de quedarse pegado.
    const wall = [{ min: { x: 1, y: 0, z: -10 }, max: { x: 2, y: 3, z: 10 } }];
    const slider = new FirstPerson({ position: { x: 0, y: 0, z: 0 }, speed: 10, radius: 0.3 });
    slider.update(1, { move: { x: 0, z: 0 }, solids: wall });
    slider.position.x = 0.5;
    slider.position.z = 0;
    // Empujando en diagonal contra la pared: x bloqueado, z libre.
    slider.yaw = 0;
    slider.update(0.1, { move: { x: -1, z: 1 }, solids: wall });   // −x local = hacia +X mundo
    ok("una pared frena su eje y deja libre el otro",
        slider.position.x <= 0.7001 && slider.position.z > 0.05,
        JSON.stringify(slider.position));

    // Un dintel a la altura de la cabeza no es una pared: se pasa por debajo.
    const lintel = [{ min: { x: -5, y: 2.3, z: 1 }, max: { x: 5, y: 3.2, z: 2 } }];
    const walker = new FirstPerson({ position: { x: 0, y: 0, z: 0 }, speed: 10, eyeHeight: 1.62 });
    walker.update(0.2, { move: { x: 0, z: 1 }, solids: lintel });
    ok("se puede pasar por debajo de un dintel",
        walker.position.z > 1.5, String(walker.position.z.toFixed(2)));
});

// --- Phone ---------------------------------------------------------------

suite("sticks de media pantalla", async () => {
    const { page, context } = await open("salas.html", devices["Pixel 7"]);
    await page.waitForFunction(() => window.raptorSalas, null, { timeout: 60000 });
    await page.evaluate(() => {
        const a = window.raptorSalas;
        // setScale(0) es lo que de verdad reasigna los búferes. `scaleIndex`
        // no existe: asignarlo era una línea que no hacía nada.
        a.autoScale = false; a.setScale(0); a.bounces = 1; a.denoise = 0; a.presences = false;
    });
    const vp = page.viewportSize();

    // Lo que hace que un stick sin sitio valga la pena: que el centro quede
    // donde pusiste el dedo. Un disco clavado en una esquina hay que
    // encontrarlo antes de moverse, y a oscuras eso es mirarte el pulgar.
    const anclaje = await page.evaluate(({ w, h }) => {
        const zona = document.querySelector(".zone.left");
        const disco = zona.querySelector(".float");
        const puntos = [[0.08, 0.30], [0.40, 0.75], [0.22, 0.55]];
        const vistos = [];
        for (const [fx, fy] of puntos) {
            const x = Math.round(w * fx);
            const y = Math.round(h * fy);
            const ev = (type) => zona.dispatchEvent(new PointerEvent(type, {
                pointerId: 9, clientX: x, clientY: y, bubbles: true, cancelable: true }));
            ev("pointerdown");
            const r = zona.getBoundingClientRect();
            vistos.push({
                pedido: [x, y],
                puesto: [Math.round(parseFloat(disco.style.left) + r.left),
                    Math.round(parseFloat(disco.style.top) + r.top)],
                visible: zona.classList.contains("on"),
            });
            ev("pointerup");
        }
        return { vistos, ocultoAlSoltar: !zona.classList.contains("on") };
    }, { w: vp.width, h: vp.height });
    const desvios = anclaje.vistos.map((v) => Math.hypot(v.pedido[0] - v.puesto[0], v.pedido[1] - v.puesto[1]));
    ok("el stick se ancla donde pongas el dedo, en cualquier parte de su mitad",
        desvios.every((d) => d < 2) && anclaje.vistos.every((v) => v.visible) && anclaje.ocultoAlSoltar,
        `tres toques repartidos por la mitad izquierda, el centro cae a menos de `
        + `${Math.max(...desvios).toFixed(1)} px de cada uno, y al soltar desaparece`);

    // Y que la mitad derecha sea suya: un pulgar en la derecha no mueve.
    const separadas = await page.evaluate(({ w, h }) => {
        const api = window.raptorSalas;
        const der = document.querySelector(".zone.right");
        const antes = { x: api.player.position.x, z: api.player.position.z, yaw: api.player.yaw };
        const x = Math.round(w * 0.8);
        const y = Math.round(h * 0.5);
        const ev = (type, dx = 0) => der.dispatchEvent(new PointerEvent(type, {
            pointerId: 11, clientX: x + dx, clientY: y, bubbles: true, cancelable: true }));
        ev("pointerdown");
        ev("pointermove", 60);
        return new Promise((res) => setTimeout(() => {
            ev("pointerup");
            res({
                giro: Math.abs(api.player.yaw - antes.yaw),
                anduvo: Math.hypot(api.player.position.x - antes.x, api.player.position.z - antes.z),
            });
        }, 700));
    }, { w: vp.width, h: vp.height });
    ok("y la mitad derecha mira sin caminar",
        separadas.giro > 1 && separadas.anduvo < 0.05,
        `arrastrando a la derecha gira ${separadas.giro.toFixed(0)}° y camina `
        + `${separadas.anduvo.toFixed(3)} m`);

    // Dos toques y arrastrás: corrés. En un teléfono no hay ninguna tecla que
    // apretar a la vez, así que el aviso tiene que ser el gesto.
    //
    // Las dos carreras salen del MISMO sitio y en la MISMA dirección, elegida
    // porque hay diez metros libres delante. Sin eso lo que se mide es dónde
    // está la pared: midiendo a ojo me daba 2,34 m caminando contra 2,25 m
    // corriendo, que no es que no corra — es que las dos chocaban.
    const correr = await page.evaluate(({ w, h }) => {
        const api = window.raptorSalas;
        const zona = document.querySelector(".zone.left");
        const x = Math.round(w * 0.25);
        const y = Math.round(h * 0.45);
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));

        // Un rumbo con sitio: se prueban vueltas enteras y se queda el que más
        // despejado esté.
        const p = api.player;
        const casa = { x: p.position.x, y: p.position.y, z: p.position.z };
        let mejorYaw = p.yaw;
        let mejorT = 0;
        for (let a = 0; a < 360; a += 15) {
            const rad = (a * Math.PI) / 180;
            const dir = { x: Math.sin(rad), y: 0, z: Math.cos(rad) };
            const ojo = { x: casa.x, y: casa.y + p.eyeHeight, z: casa.z };
            const golpe = api.castRay(api.world.boxes, ojo, dir, 20);
            const t = golpe ? golpe.t : 20;
            if (t > mejorT) { mejorT = t; mejorYaw = a; }
        }

        const tirar = async (id, doble) => {
            p.position.x = casa.x; p.position.z = casa.z;
            p.yaw = mejorYaw;
            const ev = (type, dy = 0) => zona.dispatchEvent(new PointerEvent(type, {
                pointerId: id, clientX: x, clientY: y + dy, bubbles: true, cancelable: true }));
            if (doble) { ev("pointerdown"); await espera(70); ev("pointerup"); await espera(70); }
            ev("pointerdown");
            const marcado = zona.classList.contains("boost");
            const antes = { x: p.position.x, z: p.position.z };
            ev("pointermove", -70);
            await espera(800);
            const d = Math.hypot(p.position.x - antes.x, p.position.z - antes.z);
            ev("pointerup", -70);
            await espera(250);
            return { d, marcado };
        };

        return (async () => {
            const uno = await tirar(31, false);
            const dos = await tirar(33, true);
            return {
                caminando: uno.d, corriendo: dos.d,
                marcado: dos.marcado, marcadoDeMas: uno.marcado,
                sueltoDespues: !zona.classList.contains("boost"),
                despejado: mejorT,
            };
        })();
    }, { w: vp.width, h: vp.height });
    ok("y dos toques seguidos antes de arrastrar hacen correr",
        correr.marcado && !correr.marcadoDeMas && correr.sueltoDespues
        && correr.corriendo > correr.caminando * 1.25,
        `con ${correr.despejado.toFixed(0)} m libres delante, un toque recorre `
        + `${correr.caminando.toFixed(2)} m y dos ${correr.corriendo.toFixed(2)} m en el mismo `
        + `rato, un toque solo no marca carrera, y al soltar el dedo deja de correr`);

    await context.close();
});

suite("mobile", async () => {
    for (const file of ["dyno.html", "drive.html", "sprites.html", "bosque.html", "muro.html"]) {
        const { page, context, errors } = await open(file, devices["iPhone 12"]);
        // A game opens on its menu, whose controls are ordinary DOM buttons.
        // The on-screen pad belongs to the match, so get into it first.
        if (file === "bosque.html") {
            await page.waitForFunction(() => window.raptorBosque?.scene === "menu", { timeout: 15000 });
            await page.evaluate(() => window.raptorBosque.go("juego", { acorns: 6, seconds: 60 }));
            await page.waitForFunction(() => window.raptorBosque.state, { timeout: 15000 });
            await page.waitForTimeout(300);
        }
        if (file === "muro.html") {
            await page.waitForFunction(() => window.raptorMuro?.scene === "menu", { timeout: 15000 });
            await page.evaluate(() => window.raptorMuro.go("juego", { level: 1, score: 0 }));
            await page.waitForFunction(() => window.raptorMuro.state, { timeout: 15000 });
            await page.waitForTimeout(300);
        }
        const fit = await page.evaluate(() => {
            const stage = document.querySelector("#stage").getBoundingClientRect();
            const pads = [...document.querySelectorAll(".pad")];
            return {
                pads: pads.length,
                inside: pads.every((p) => {
                    const b = p.getBoundingClientRect();
                    return b.left >= stage.left - 1 && b.right <= stage.right + 1
                        && b.top >= stage.top - 1 && b.bottom <= stage.bottom + 1;
                }),
                noScroll: document.documentElement.scrollWidth <= window.innerWidth + 1,
            };
        });
        ok(`${file}: los mandos caben dentro de la pista`, fit.inside && fit.pads > 0, JSON.stringify(fit));
        ok(`${file}: no hay scroll horizontal`, fit.noScroll);
        ok(`${file}: sin errores`, errors.length === 0, errors.join(" | "));
        await context.close();
    }
});


suite("moverse", async () => {
    const { page } = await open("salas.html");
    await page.waitForFunction(() => !!window.raptorSalas, { timeout: 60000 });
    await page.mouse.click(600, 400);

    // Mientras te movés baja la RESOLUCIÓN, no los rebotes. Durante mucho
    // tiempo fue al revés, y es el peor de los dos cambios: medido a la misma
    // fluidez contra una referencia convergida, tres rebotes a 288p están 2,6
    // veces más cerca de la verdad que dos a 360p. Los dos errores son de
    // distinta especie — cortar rebotes quita luz que nunca vuelve, y bajar
    // resolución quita detalle, que el ojo perdona y más aún en movimiento.
    await page.evaluate(() => {
        const api = window.raptorSalas;
        api.presences = false; api.clearFlares(); api.clearBurst();
        api.bounces = 3;
        api.setScale(4);                      // 480p fijo, lejos del suelo
        api.player.pitch = 0;
    });
    const quieto = await page.evaluate(async () => {
        await new Promise((r) => setTimeout(r, 900));
        const api = window.raptorSalas;
        return { res: api.traceSize, baja: api.lowered, reb: api.bounces };
    });
    await page.keyboard.down("w");
    const andando = await page.evaluate(async () => {
        await new Promise((r) => setTimeout(r, 1200));
        const api = window.raptorSalas;
        return { res: api.traceSize, baja: api.lowered, reb: api.bounces };
    });
    await page.keyboard.up("w");
    const parado = await page.evaluate(async () => {
        await new Promise((r) => setTimeout(r, 1500));
        const api = window.raptorSalas;
        return { res: api.traceSize, baja: api.lowered };
    });

    ok("andar baja la resolución, y parar la devuelve",
        !quieto.baja && andando.baja && !parado.baja
        && andando.res[1] < quieto.res[1]
        && parado.res[0] === quieto.res[0] && parado.res[1] === quieto.res[1],
        `quieto ${quieto.res.join("×")}, andando ${andando.res.join("×")} `
        + `(${(quieto.res[0] * quieto.res[1] / (andando.res[0] * andando.res[1])).toFixed(1)}× menos `
        + `píxeles), y al parar vuelve a ${parado.res.join("×")}`);

    ok("y los rebotes NO bajan: es lo contrario de lo que conviene",
        andando.reb === quieto.reb && andando.reb === 3,
        `${andando.reb} rebotes andando y ${quieto.reb} quieto — cortar un rebote `
        + `quita luz que no vuelve con más muestras, y bajar resolución sólo quita detalle`);

    await page.close();
});

suite("el doble toque sobrevive a un fotograma lento", async () => {
    const { page, context } = await open("salas.html", devices["Galaxy A55 landscape"]);
    await page.waitForFunction(() => window.raptorSalas, null, { timeout: 60000 });
    await page.evaluate(() => {
        const a = window.raptorSalas;
        a.autoScale = false; a.setScale(0); a.bounces = 1; a.denoise = 0; a.presences = false;
    });
    const vp = page.viewportSize();

    // Las ventanas del doble toque se miden con los sellos de tiempo de
    // pointerdown y pointerup, y esos eventos los entrega el hilo principal:
    // mientras dura un fotograma el hilo está ocupado y los eventos esperan.
    // Con 300 ms de ventana sobre un fotograma de 16 ms sobra sitio; sobre uno
    // de 140 ms la ventana son dos fotogramas, y el gesto es imposible de
    // hacer. Medido en un teléfono emulado: a 7 fps un toque de 70 ms se
    // entrega como uno de 478, y a 0,2 fps como uno de 17.600.
    const ventanas = await page.evaluate(() => {
        const s = window.raptorSalas.sticks.move;
        s.pace(16);
        const rapido = { ventana: s.tapWindow, aguante: s.tapHold };
        s.pace(140);
        const lento = { ventana: s.tapWindow, aguante: s.tapHold };
        s.pace(16);
        return { rapido, lento };
    });
    ok("las ventanas del doble toque crecen con lo que cuesta un fotograma",
        ventanas.rapido.ventana === 300 && ventanas.rapido.aguante === 260
        && ventanas.lento.ventana >= 840 && ventanas.lento.aguante >= 700,
        `a 16 ms por fotograma la ventana son ${ventanas.rapido.ventana} ms y el aguante `
        + `${ventanas.rapido.aguante}; a 140 ms pasan a ${ventanas.lento.ventana} y `
        + `${ventanas.lento.aguante}`);

    // Y el mismo gesto, con los mismos tiempos, contado dos veces: una con
    // fotogramas cortos y otra con fotogramas largos. El primer toque dura 400
    // ms, que es lo que dura un toque de verdad de 70 ms cuando el hilo está
    // ocupado. Con fotogramas cortos eso NO es un toque —y está bien que no lo
    // sea, 400 ms quieto es apoyar el dedo— y con fotogramas largos sí.
    //
    // La prueba de más arriba no puede ver esto: fabrica sus propios
    // PointerEvent, que llevan el sello de tiempo del momento en que se
    // construyen, así que el retraso del hilo nunca aparece. Aquí los tiempos
    // se imponen a mano, que es la única forma de reproducirlo sin tener que
    // poner la página de rodillas.
    const gesto = async (frameMs) => await page.evaluate(async ({ ms, w, h }) => {
        const api = window.raptorSalas;
        const s = api.sticks.move;
        const zona = document.querySelector(".zone.left");
        const x = Math.round(w * 0.25);
        const y = Math.round(h * 0.45);
        s.pace(ms);
        const espera = (t) => new Promise((r) => setTimeout(r, t));
        const ev = (type, dx, dy) => zona.dispatchEvent(new PointerEvent(type, {
            pointerId: 21, clientX: x + dx, clientY: y + dy, bubbles: true, cancelable: true }));
        // Primer toque: baja, y sube 400 ms después sin haberse movido.
        ev("pointerdown", 0, 0);
        await espera(400);
        ev("pointerup", 0, 0);
        await espera(120);
        // Segundo: baja y arrastra.
        ev("pointerdown", 0, 0);
        ev("pointermove", 0, -70);
        await espera(60);
        const corre = s.boosted;
        ev("pointerup", 0, -70);
        s.pace(16);
        return corre;
    }, { ms: frameMs, w: vp.width, h: vp.height });

    const conFotogramaCorto = await gesto(16);
    const conFotogramaLargo = await gesto(140);
    ok("y un toque que el hilo bloqueado alarga sigue contando como toque",
        conFotogramaLargo && !conFotogramaCorto,
        `el mismo gesto, con el primer toque entregado 400 ms después: a 16 ms por `
        + `fotograma no corre (${conFotogramaCorto}) y a 140 ms sí (${conFotogramaLargo})`);

    // Los tres botones del teléfono viven DENTRO de la mitad derecha, que es la
    // zona de mirar. Que se dibujen encima no basta: el dedo tiene que llegar
    // al botón y no a la zona, y arrastrarlo un poco —cosa que un pulgar hace
    // siempre— no puede girar la cámara.
    const pulgar = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (t) => new Promise((r) => setTimeout(r, t));
        const out = [];
        let id = 40;
        for (const el of document.querySelectorAll(".tbtn")) {
            const r = el.getBoundingClientRect();
            const cx = Math.round(r.x + r.width / 2);
            const cy = Math.round(r.y + r.height / 2);
            const encima = document.elementFromPoint(cx, cy);
            const antes = { yaw: api.player.yaw, pitch: api.player.pitch };
            id += 1;
            const ev = (type, dx, dy) => (encima || el).dispatchEvent(new PointerEvent(type, {
                pointerId: id, clientX: cx + dx, clientY: cy + dy, bubbles: true, cancelable: true }));
            ev("pointerdown", 0, 0);
            for (let i = 1; i <= 5; i++) ev("pointermove", i * 4, i * 3);
            await espera(140);
            ev("pointerup", 20, 15);
            await espera(140);
            out.push({
                t: (el.textContent || "").trim(),
                w: Math.round(r.width), h: Math.round(r.height),
                loAlcanza: el.contains(encima) || encima === el,
                giro: Math.abs(api.player.yaw - antes.yaw) + Math.abs(api.player.pitch - antes.pitch),
            });
        }
        return out;
    });
    ok("el dedo alcanza los botones, que están dentro de la zona de mirar",
        pulgar.length >= 3 && pulgar.every((x) => x.loAlcanza && x.w >= 44 && x.h >= 44),
        pulgar.map((x) => `${x.t} ${x.w}×${x.h}`).join(" · ")
        + ` — los ${pulgar.length} reciben el toque ellos`);
    ok("y apretarlos no gira la cámara, aunque el pulgar se arrastre encima",
        pulgar.every((x) => x.giro < 0.01),
        `arrastrando 20×15 px sobre cada botón, la cámara se movió como mucho `
        + `${Math.max(...pulgar.map((x) => x.giro)).toFixed(3)}°`);

    await page.close();
    await context.close();
});

suite("el azar y la cola", async () => {
    // --- El generador ------------------------------------------------------
    //
    // El trazador pide millones de números al azar por fotograma y los usa
    // para elegir direcciones. Si el generador no reparte bien, no sale ruido:
    // salen direcciones preferidas, y la luz indirecta va sistemáticamente al
    // sitio equivocado. Eso no se nota mirando —se ve como una imagen -- y no
    // se va con más muestras, porque no es ruido, es sesgo.
    //
    // El que había encadenaba hash11 sobre flotantes consecutivos: media
    // 0,4956 en vez de 0,5, y en dos dimensiones algunas direcciones salían un
    // 30 % más a menudo que otras. Esta prueba es la guardia.
    //
    // Los hashes van transcritos a JS con Math.fround para imitar los floats
    // de 32 bits del shader. Si se tocan allí, hay que tocarlos aquí.
    const f = Math.fround;
    const fract = (x) => f(x - Math.floor(x));
    const hash12 = (x, y) => {
        let p0 = fract(f(x * 0.1031)), p1 = fract(f(y * 0.1031)), p2 = fract(f(x * 0.1031));
        const d = f(p0 * f(p1 + 33.33) + p1 * f(p2 + 33.33) + p2 * f(p0 + 33.33));
        p0 = f(p0 + d); p1 = f(p1 + d); p2 = f(p2 + d);
        return fract(f(f(p0 + p1) * p2));
    };
    // Tal y como lo pide el shader. El índice mueve LAS DOS componentes: con
    // una sola, dos llamadas seguidas comparten la otra y los pares salen peor
    // repartidos — chi² de 302 contra 252.
    const rand = (px, py, k, frame) =>
        hash12(f(px + f(k * 113.7)), f(py + f(frame * 0.7919) + f(k * 57.31)));

    const G1 = 10, G2 = 16;
    const uno = new Array(G1).fill(0);
    const dos = new Array(G2 * G2).fill(0);
    let suma = 0, n = 0, pares = 0;
    for (let px = 0; px < 220; px++) {
        for (let py = 0; py < 220; py++) {
            for (let frame = 0; frame < 6; frame++) {
                for (let k = 1; k <= 8; k += 2) {
                    const a = rand(px, py, k, frame);
                    const b = rand(px, py, k + 1, frame);
                    suma += a + b; n += 2;
                    uno[Math.min(G1 - 1, (a * G1) | 0)]++;
                    uno[Math.min(G1 - 1, (b * G1) | 0)]++;
                    dos[Math.min(G2 - 1, (a * G2) | 0) * G2 + Math.min(G2 - 1, (b * G2) | 0)]++;
                    pares++;
                }
            }
        }
    }
    const chi = (celdas, total) => {
        const esp = total / celdas.length;
        return celdas.reduce((s, c) => s + ((c - esp) ** 2) / esp, 0);
    };
    const media = suma / n;
    const chi1 = chi(uno, n);
    const chi2 = chi(dos, pares);
    // Umbrales al 1 %: 21,7 con 9 grados de libertad, 310 con 255.
    ok("el azar reparte bien de uno en uno",
        Math.abs(media - 0.5) < 0.002 && chi1 < 21.7,
        `${n.toLocaleString()} números: media ${media.toFixed(5)} (ideal 0,5) `
        + `y chi² ${chi1.toFixed(0)} sobre diez décimos (umbral al 1 % 21,7; `
        + `el generador anterior daba 0,49560 y 2317)`);
    ok("y de dos en dos, que es como se pide una dirección",
        chi2 < 310,
        `${pares.toLocaleString()} pares en una rejilla de ${G2}×${G2}: chi² ${chi2.toFixed(0)} `
        + `(umbral al 1 % 310; el anterior daba 13620, con direcciones que salían `
        + `un 30 % más a menudo que otras)`);

    // Y que nadie vuelva a encadenar hash11 sobre flotantes consecutivos.
    const fuente = await readFile(join(root, "salas/tracer.js"), "utf8");
    ok("y el shader no vuelve al generador encadenado",
        !/gSeed\s*\+=\s*1\.0/.test(fuente) && /gWhite\s*\+=\s*1\.0/.test(fuente),
        "rand() indexa el hash en vez de encadenarlo sobre su propia salida");

    // --- La cola -----------------------------------------------------------
    const { page } = await open("salas.html");
    await page.waitForFunction(() => !!window.raptorSalas, { timeout: 60000 });
    await page.mouse.click(600, 400);

    const cola = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        api.setScale(0); api.denoise = 0; api.presences = false;
        api.clearFlares(); api.clearBurst();
        const p = api.player; p.yaw = 35; p.pitch = -5;

        // El fondo sale de la escena, no de una constante: con el edificio
        // apagado no hay luz múltiple que reponer, y una constante pintaría de
        // gris algo que tiene que estar negro.
        api.lamps = false; await espera(300);
        const apagado = api.tailAmbient;
        api.lamps = true; await espera(400);
        const encendido = api.tailAmbient;

        const l = (a, o) => 0.2126 * a[o] + 0.7152 * a[o + 1] + 0.0722 * a[o + 2];
        const foto = async (reb, prop, amb, n) => {
            api.bounces = reb; api.tail = prop; api.tailAmbient = amb;
            await espera(200); api.resetAccumulation();
            const hasta = Date.now() + 120000;
            while (api.samples < n && Date.now() < hasta) await espera(150);
            return Float32Array.from(api.readShown());
        };
        const N = 60;
        const ref = await foto(6, 0, 0, N);
        const error = (a) => {
            let d = 0, br = 0, n = 0;
            for (let o = 0; o < a.length; o += 4) {
                const c = l(a, o); d += Math.abs(c - l(ref, o)); br += c; n++;
            }
            return { d: d / n, br: br / n };
        };
        const base = error(ref).br;
        const sin = error(await foto(2, 0, 0, N));
        const con = error(await foto(2, 0.12, encendido, N));
        api.tail = 0.12; api.tailAmbient = encendido;
        return {
            apagado, encendido,
            luzSin: 100 * sin.br / base, luzCon: 100 * con.br / base,
            errSin: sin.d, errCon: con.d,
        };
    });
    ok("el fondo de la cola sale de la escena, y es cero a oscuras",
        cola.apagado === 0 && cola.encendido > 0.02,
        `con las lámparas apagadas vale ${cola.apagado} —un edificio a oscuras no `
        + `tiene luz múltiple que reponer— y con la planta entera, ${cola.encendido.toFixed(4)}`);
    ok("y estimar la luz que no se traza acerca dos rebotes a la verdad, gratis",
        cola.errCon < cola.errSin * 0.85,
        `contra seis rebotes: sin cola ${cola.errSin.toFixed(4)} de error y el `
        + `${cola.luzSin.toFixed(1)} % de la luz; con cola ${cola.errCon.toFixed(4)} y el `
        + `${cola.luzCon.toFixed(1)} % — ${(cola.errSin / cola.errCon).toFixed(2)}× mejor `
        + `con el mismo número de rayos`);
    await page.close();
});

suite("reiniciar y sonar", async () => {
    const { page } = await open("salas.html");
    await page.waitForFunction(() => !!window.raptorSalas, { timeout: 60000 });
    await page.mouse.click(400, 260);

    // --- Reiniciar de verdad ------------------------------------------------
    //
    // Reportado desde dentro como DOS fallos distintos: «hago clic y no se
    // reinicia, tengo que apretar Escape primero» y «en la partida nueva
    // termino poniendo una bengala y no puedo tocar los interruptores». Eran
    // dos, y ninguno de los dos tenía que ver con lo que parecía.
    //
    // El primero: mostrar el cartel dejaba el ratón CAPTURADO por el lienzo,
    // así que el clic iba al lienzo y no al cartel. El segundo: reiniciar
    // olvidaba las sombras y nada más, así que la partida nueva arrancaba con
    // `won` puesto y las seis salas encendidas, pulsar una llave devolvía
    // false, y la `E` caía al else y tiraba una bengala.
    const reinicio = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        api.autoScale = false; api.scaleIndex = 0; api.bounces = 1;
        api.clearFlares(); api.clearBurst();

        // Ganar a mano.
        let pulsadas = 0;
        for (let i = 0; i < 80 && api.litRoomCount < api.goal; i++) {
            const sw = api.world.switches[i % Math.max(1, api.world.switches.length)];
            if (!sw) break;
            const p = api.player;
            p.position.x = sw.x + sw.nx * 1.0;
            p.position.z = sw.z + sw.nz * 1.0;
            p.yaw = Math.atan2(-sw.nx, -sw.nz) * 180 / Math.PI;
            p.pitch = -8;
            await espera(80);
            if (api.flipSwitch()) pulsadas++;
        }
        const ganó = api.won;
        const cartel = document.querySelector(".over");
        const carteVisible = cartel.classList.contains("show");
        const bengalasAntes = api.flares.length;

        // Reiniciar como quien juega: un clic en el cartel, sin Escape.
        cartel.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        await espera(350);
        const sigueElCartel = cartel.classList.contains("show");

        // Y ahora, en la partida nueva, pulsar una llave.
        const sw = api.world.switches[0];
        const p = api.player;
        p.position.x = sw.x + sw.nx * 1.0;
        p.position.z = sw.z + sw.nz * 1.0;
        p.yaw = Math.atan2(-sw.nx, -sw.nz) * 180 / Math.PI;
        p.pitch = -8;
        await espera(200);
        const pudoPulsar = api.flipSwitch();
        const bengalasNuevas = api.flares.length - bengalasAntes;

        api.clearFlares();
        return { ganó, pulsadas, carteVisible, sigueElCartel, pudoPulsar,
            bengalasNuevas, won: api.won, salas: api.litRoomCount };
    });
    ok("ganar muestra el cartel, y UN clic reinicia sin tener que apretar Escape",
        reinicio.ganó && reinicio.carteVisible && !reinicio.sigueElCartel,
        `${reinicio.pulsadas} llaves pulsadas, salió el cartel y un solo clic lo cerró`);
    ok("y en la partida nueva la llave vuelve a funcionar, sin tirar una bengala",
        !reinicio.won && reinicio.pudoPulsar && reinicio.bengalasNuevas === 0
        && reinicio.salas === 1,
        `tras reiniciar: won ${reinicio.won}, la llave respondió, `
        + `${reinicio.salas} sala encendida y ${reinicio.bengalasNuevas} bengalas nuevas`);

    // --- Los pasos ----------------------------------------------------------
    //
    // Van por DISTANCIA RECORRIDA y no por tiempo, así que el ritmo sale solo
    // de lo rápido que vayas y chocar contra una pared no suena. Se mide eso:
    // metros por pisada.
    await page.evaluate(() => {
        const api = window.raptorSalas;
        const audio = api.app.audio;
        window.__real = audio.play.bind(audio);
        window.__son = [];
        audio.play = (buf, o = {}) => {
            window.__son.push({ loop: !!o.loop, situado: !!o.position });
            return window.__real(buf, o);
        };
        api.presences = false;        // que no se cuele el roce de una que sale
        api.clearFlares(); api.clearBurst();
        // Apuntar a donde haya sitio para andar.
        const p = api.player;
        const alto = { x: p.position.x, y: p.position.y + p.eyeHeight, z: p.position.z };
        let mejor = null;
        for (let a = 0; a < 360; a += 10) {
            const r = a * Math.PI / 180;
            const d = { x: Math.sin(r), y: 0, z: Math.cos(r) };
            const g = api.castRay(api.world.boxes, alto, d, 40);
            const libre = g ? g.t : 40;
            if (!mejor || libre > mejor.libre) mejor = { libre, a };
        }
        p.yaw = mejor.a;
        p.pitch = 0;
        window.__antes = { x: p.position.x, z: p.position.z, n: window.__son.length, hueco: mejor.libre };
    });
    await page.keyboard.down("w");
    await new Promise((r) => setTimeout(r, 4000));
    await page.keyboard.up("w");
    const andar = await page.evaluate(() => {
        const api = window.raptorSalas;
        const p = api.player;
        const rec = Math.hypot(p.position.x - window.__antes.x, p.position.z - window.__antes.z);
        const pasos = window.__son.slice(window.__antes.n).filter((x) => !x.loop && !x.situado).length;
        return { rec, pasos, hueco: window.__antes.hueco };
    });
    ok("caminar suena, y el ritmo sale de los metros y no del reloj",
        andar.rec > 4 && andar.pasos >= 4
        && andar.rec / andar.pasos > 0.5 && andar.rec / andar.pasos < 1.3,
        `${andar.rec.toFixed(1)} m por un hueco de ${andar.hueco.toFixed(0)} m dan `
        + `${andar.pasos} pisadas, una cada ${(andar.rec / andar.pasos).toFixed(2)} m`);

    // Y empujando contra una pared NO suenan. Es la mitad que importa del
    // diseño: con un reloj habría que acordarse de apagarlos al chocar, y
    // nadie se acuerda. Por distancia no hay nada que apagar.
    await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const p = api.player;
        const alto = { x: p.position.x, y: p.position.y + p.eyeHeight, z: p.position.z };
        let cerca = null;
        for (let a = 0; a < 360; a += 10) {
            const r = a * Math.PI / 180;
            const d = { x: Math.sin(r), y: 0, z: Math.cos(r) };
            const g = api.castRay(api.world.boxes, alto, d, 40);
            if (g && (!cerca || g.t < cerca.t)) cerca = { t: g.t, a, d };
        }
        // Pegado a ella y mirándola de frente.
        p.position.x += cerca.d.x * Math.max(0, cerca.t - 0.3);
        p.position.z += cerca.d.z * Math.max(0, cerca.t - 0.3);
        p.yaw = cerca.a;
        p.pitch = 0;
        await espera(300);
        window.__pared = { x: p.position.x, z: p.position.z, n: window.__son.length };
    });
    await page.keyboard.down("w");
    await new Promise((r) => setTimeout(r, 2500));
    await page.keyboard.up("w");
    const pegado = await page.evaluate(() => {
        const p = window.raptorSalas.player;
        return {
            rec: Math.hypot(p.position.x - window.__pared.x, p.position.z - window.__pared.z),
            pasos: window.__son.slice(window.__pared.n).filter((x) => !x.loop && !x.situado).length,
        };
    });
    ok("y empujar contra una pared no suena a nada",
        pegado.rec < 0.6 && pegado.pasos === 0,
        `dos segundos y medio de W contra la pared: ${pegado.rec.toFixed(2)} m `
        + `y ${pegado.pasos} pisadas`);

    // --- El canto -----------------------------------------------------------
    const canto = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        window.__son.length = 0;
        api.presences = true;
        const hasta = Date.now() + 60000;
        while (api.shades.present === 0 && Date.now() < hasta) await espera(300);
        await espera(1500);
        const presentes = api.shades.present;
        const bucles = window.__son.filter((x) => x.loop && x.situado).length;
        api.presences = false;
        await espera(300);
        const trasApagar = window.__son.filter((x) => x.loop && x.situado).length;
        api.app.audio.play = window.__real;
        return { presentes, bucles, trasApagar };
    });
    ok("cada sombra canta desde su sitio, una voz por presencia",
        canto.presentes > 0 && canto.bucles >= canto.presentes
        && canto.trasApagar === canto.bucles,
        `${canto.presentes} presentes dan ${canto.bucles} voces en bucle situadas, `
        + `y apagarlas no abre ninguna más`);
});

suite("relieve y llaves", async () => {
    const { page } = await open("salas.html");
    await page.waitForFunction(() => !!window.raptorSalas, { timeout: 60000 });
    await page.mouse.click(400, 260);

    // El relieve de las paredes. Se mide en la vista de ALBEDO —el color
    // crudo, sin luz— porque ahí una pared lisa es un rectángulo de un solo
    // valor y cualquier variación que aparezca es relieve y nada más. Medirlo
    // con luz mezclaría el relieve con el sombreado, y entonces el número
    // sube igual aunque la pared siga lisa.
    const relieve = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { debug: api.debug, lamps: api.lamps, hold: api.torchHold,
            pres: api.presences, auto: api.autoScale, esc: api.scaleIndex };
        api.presences = false;          // que no se cuele una sombra en el encuadre
        api.clearFlares(); api.clearBurst();
        api.autoScale = false; api.scaleIndex = 1;
        api.torchHold = true;
        api.debug = 2;                  // albedo

        // Mirando a una pared que esté a una distancia razonable.
        const p = api.player;
        const ojo = { x: p.position.x, y: p.position.y + p.eyeHeight, z: p.position.z };
        let mejor = null;
        for (let a = 0; a < 360; a += 10) {
            const rad = a * Math.PI / 180;
            const dir = { x: Math.sin(rad), y: 0, z: Math.cos(rad) };
            const golpe = api.castRay(api.world.boxes, ojo, dir, 30);
            if (golpe && golpe.t > 2.5 && (!mejor || golpe.t < mejor.t)) mejor = { t: golpe.t, a };
        }
        p.yaw = mejor ? mejor.a : p.yaw;
        p.pitch = 0;
        api.resetAccumulation();
        await espera(1600);

        // Variación entre vecinos dentro de la pared. Se descartan los píxeles
        // muy oscuros y los saltos grandes: un salto grande es el borde de la
        // pared contra otra cosa, no relieve.
        const [w, h] = api.traceSize;
        const img = api.readShown();
        let suma = 0, n = 0;
        for (let y = Math.floor(h * 0.35); y < Math.floor(h * 0.65); y++) {
            for (let x = Math.floor(w * 0.35); x < Math.floor(w * 0.65) - 1; x++) {
                const i = (y * w + x) * 4;
                const j = (y * w + x + 1) * 4;
                if (img[i] < 0.03 || img[j] < 0.03) continue;
                const d = Math.abs(img[i] - img[j]);
                if (d > 0.4) continue;
                suma += d; n++;
            }
        }
        api.debug = antes.debug; api.lamps = antes.lamps; api.torchHold = antes.hold;
        api.presences = antes.pres; api.autoScale = antes.auto; api.scaleIndex = antes.esc;
        api.resetAccumulation();
        return { variacion: n ? suma / n : 0, pixeles: n, aQue: mejor ? mejor.t : 0 };
    });
    ok("las paredes tienen relieve, no son un color plano",
        relieve.pixeles > 500 && relieve.variacion > 0.002,
        `en la vista de albedo, ${relieve.pixeles} píxeles de pared a `
        + `${relieve.aQue.toFixed(1)} m varían ${relieve.variacion.toFixed(4)} entre vecinos `
        + `(una pared de un solo color daría 0)`);

    // Una llave enciende SU sala, y sólo esa. Es el objetivo entero del juego,
    // así que tiene que estar comprobado que hace algo visible.
    const llave = await page.evaluate(async () => {
        const api = window.raptorSalas;
        const espera = (ms) => new Promise((r) => setTimeout(r, ms));
        const antes = { lamps: api.lamps, hold: api.torchHold, pres: api.presences,
            auto: api.autoScale, esc: api.scaleIndex, reb: api.bounces };
        api.presences = false;
        api.clearFlares(); api.clearBurst();
        api.lamps = false; api.torchHold = true;
        api.autoScale = false; api.scaleIndex = 1; api.bounces = 2;

        const brillo = async () => {
            api.resetAccumulation();
            await espera(2000);
            const img = api.readShown();
            let s = 0;
            for (let i = 0; i < img.length; i += 4) s += img[i] + img[i + 1] + img[i + 2];
            return s / (img.length / 4) / 3;
        };

        // Caminar hasta la llave más cercana de la ventana y pulsarla.
        const sw = api.world.switches[0];
        if (!sw) return { sinLlave: true };
        const p = api.player;
        p.position.x = sw.x + sw.nx * 1.0;
        p.position.z = sw.z + sw.nz * 1.0;
        p.yaw = Math.atan2(-sw.nx, -sw.nz) * 180 / Math.PI;
        p.pitch = -8;
        await espera(200);

        const apagada = await brillo();
        const alcance = api.switchInReach() !== null;
        const pulso = api.flipSwitch();
        const encendida = await brillo();

        api.lamps = antes.lamps; api.torchHold = antes.hold; api.presences = antes.pres;
        api.autoScale = antes.auto; api.scaleIndex = antes.esc; api.bounces = antes.reb;
        api.resetAccumulation();
        return { apagada, encendida, alcance, pulso, salas: api.litRoomCount, meta: api.goal };
    });
    ok("una llave enciende su sala, y se nota",
        !llave.sinLlave && llave.alcance && llave.pulso
        && llave.encendida > llave.apagada * 3,
        `de pie delante de la placa: a oscuras ${llave.apagada.toFixed(4)}, `
        + `pulsada ${llave.encendida.toFixed(4)} `
        + `(${(llave.encendida / llave.apagada).toFixed(1)}×), ${llave.salas} de ${llave.meta} salas`);

    // Y las llaves no se mueven cuando se mueve la ventana: la que pulsaste
    // tiene que seguir donde estaba al volver, o encender la planta sería
    // encender una lista que cambia sola.
    const quietas = await page.evaluate(() => {
        const api = window.raptorSalas;
        const centro = api.windowCell;
        const antes = api.world.switches.map((s) => `${s.id}@${s.x.toFixed(3)},${s.z.toFixed(3)}`);
        api.rebuildWorld({ c: centro.c + 2, r: centro.r + 1 });
        const despues = new Set(api.world.switches.map((s) => `${s.id}@${s.x.toFixed(3)},${s.z.toFixed(3)}`));
        api.rebuildWorld(centro);
        const comunes = api.world.switches.length;
        const movidas = antes.filter((k) => !despues.has(k)
            && [...despues].some((d) => d.split("@")[0] === k.split("@")[0]));
        return { antes: antes.length, movidas: movidas.length, comunes };
    });
    ok("y una llave no se mueve cuando se mueve la ventana",
        quietas.movidas === 0 && quietas.antes > 5,
        `${quietas.antes} llaves, y al correr la ventana dos celdas ninguna cambió de sitio`);
});

// --- Run -----------------------------------------------------------------

corriendo = true;
for (const { name, fn } of suites) {
    if (only.length && !only.some((f) => name.includes(f))) continue;
    group = name;
    console.log(`\n== ${name} ==`);
    await fn();
}

await browser.close();

console.log(failures.length
    ? `\n${failures.length} fallo(s), ${passed} correcto(s):\n  ${failures.join("\n  ")}`
    : `\n${passed} comprobaciones, todo en verde.`);
process.exit(failures.length ? 1 : 0);
