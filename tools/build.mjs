// Raptor's build. Two outputs from one module graph:
//
//   dist/       the framework as a library — raptor.js (ESM) and
//               raptor.global.js (a classic <script> that sets window.Raptor)
//   *.html      the demos, each a single self-contained file you can open by
//               double-clicking: no server, no network, no build on the user's
//               side
//
//     node tools/build.mjs           build everything
//     node tools/build.mjs --check   validate without writing anything
//
// How it works, and why it is written this way:
//
// The generated pages are plain <script> — no modules — so every declaration
// lands in one shared global scope. That has a sharp edge: two files declaring
// the same top-level `const` is a SyntaxError that blanks the whole page, and
// two declaring the same `function` silently shadow each other. The old build
// listed each page's modules by hand, in dependency order, which meant both
// failure modes were one forgotten edit away — and both happened, more than
// once.
//
// So this build does not take a list. It reads the `import` statements, walks
// the graph from each entry point, and emits the modules in dependency order.
// Then it checks every top-level name across each bundle and *fails* if two
// files collide. Adding a module to a demo is now: import it.

import vm from "node:vm";
import { readFile, writeFile, mkdir } from "fs/promises";
import { fileURLToPath } from "url";
import { dirname, join, resolve as resolvePath, relative } from "path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK_ONLY = process.argv.includes("--check");

// --- Pages ---------------------------------------------------------------
// Each entry is a module; its imports decide what goes in the bundle.

const PAGES = [
    { out: "engine.html", title: "Raptor Engine — Formas", entry: "components/main.js" },
    { out: "editor.html", title: "Raptor Editor", entry: "editor/editor.js" },
    { out: "tanks.html", title: "Raptor — Cañón vs Blindaje", entry: "weapons/tanksDemo.js" },
    { out: "dyno.html", title: "Raptor — Banco de pruebas: motor y caja", entry: "vehicles/dynoDemo.js" },
    { out: "drive.html", title: "Raptor — Batalla de tanques", entry: "controls/driveDemo.js" },
    { out: "sprites.html", title: "Raptor — Sprites y animación", entry: "sprites/spritesDemo.js" },
    { out: "assets.html", title: "Raptor — Carga de assets", entry: "assets/assetsDemo.js" },
    { out: "bosque.html", title: "El Bosque — juego hecho con Raptor", entry: "game/main.js" },
    { out: "muro.html", title: "El Muro — juego hecho con Raptor", entry: "muro/main.js" },
    { out: "salas.html", title: "Las Salas — trazado de rayos en tiempo real", entry: "salas/main.js" },

    // --- 3D -------------------------------------------------------------
    { out: "shapes3d.html", title: "Raptor 3D — Formas", entry: "demos3d/shapes3d.js" },
    { out: "editor3d.html", title: "Raptor 3D — Editor", entry: "demos3d/editor3d.js" },
    { out: "tanks3d.html", title: "Raptor 3D — Cañón vs Blindaje", entry: "demos3d/tanks3d.js" },
    { out: "dyno3d.html", title: "Raptor 3D — Banco de pruebas", entry: "demos3d/dyno3d.js" },
    { out: "sprites3d.html", title: "Raptor 3D — Texturas y billboards", entry: "demos3d/sprites3d.js" },
    { out: "assets3d.html", title: "Raptor 3D — Carga de assets", entry: "demos3d/assets3d.js" },
    { out: "drive3d.html", title: "Raptor 3D — Batalla de tanques", entry: "demos3d/drive3d.js" },
    { out: "bosque3d.html", title: "El Bosque 3D — juego hecho con Raptor", entry: "demos3d/bosque3d.js" },
];

// The library build. Its entry is the framework's public surface.
const LIBRARY = { entry: "raptor.js", name: "Raptor" };

// --- Module graph --------------------------------------------------------

const IMPORT_RE = /^\s*import\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']\s*;?\s*$/gm;
const REEXPORT_RE = /^\s*export\s+(\*|\{[^}]*\})\s*from\s*["']([^"']+)["']\s*;?\s*$/gm;

// Only relative specifiers are part of the graph — a bare "gl-matrix" would be
// a vendor script, and there are none in the source.
function isLocal(spec) {
    return spec.startsWith("./") || spec.startsWith("../");
}

function resolveSpec(fromFile, spec) {
    return relative(root, resolvePath(dirname(join(root, fromFile)), spec)).split("\\").join("/");
}

async function readModule(rel, cache) {
    if (!cache.has(rel)) cache.set(rel, await readFile(join(root, rel), "utf8"));
    return cache.get(rel);
}

function dependenciesOf(code, rel) {
    const deps = [];
    for (const re of [IMPORT_RE, REEXPORT_RE]) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(code)) !== null) {
            const spec = re === IMPORT_RE ? m[1] : m[2];
            if (isLocal(spec)) deps.push(resolveSpec(rel, spec));
        }
    }
    return deps;
}

// Post-order depth-first walk: a module is emitted only after everything it
// imports, which is exactly the order a flat script needs. Cycles are reported
// rather than hung on — with `class B extends A` across files, a cycle is a
// real bug, not a style choice.
async function moduleOrder(entry, cache) {
    const order = [];
    const state = new Map(); // rel -> "visiting" | "done"
    const cycles = [];

    async function visit(rel, stack) {
        if (state.get(rel) === "done") return;
        if (state.get(rel) === "visiting") {
            cycles.push([...stack.slice(stack.indexOf(rel)), rel].join(" → "));
            return;
        }
        state.set(rel, "visiting");
        const code = await readModule(rel, cache);
        for (const dep of dependenciesOf(code, rel)) await visit(dep, [...stack, rel]);
        state.set(rel, "done");
        order.push(rel);
    }

    await visit(entry, []);
    return { order, cycles };
}

// --- Source transforms ---------------------------------------------------

// Turns a module into plain script text. Imports and re-exports vanish (the
// bundle is one scope, so the bindings are already there); `export` keywords
// are dropped so declarations stay declarations.
function stripModuleSyntax(code) {
    return code
        .replace(IMPORT_RE, "")
        .replace(REEXPORT_RE, "")
        .split("\n")
        .filter((line) => !/^\s*export\s*\{[^}]*\}\s*;?\s*$/.test(line))
        .map((line) => line.replace(/^(\s*)export\s+default\s+(class|function|async\s+function)\b/, "$1$2"))
        .map((line) => line.replace(/^\s*export\s+default\s+([A-Za-z_$][\w$]*)\s*;\s*$/, ""))
        .map((line) => line.replace(/^(\s*)export\s+(class|function|async\s+function|const|let|var)\b/, "$1$2"))
        .join("\n");
}

// Top-level declarations, found by column: everything in this codebase indents
// inside a block, so a declaration starting at column 0 is top-level. That is a
// heuristic, but a checked one — a false positive would only ever *add* a
// collision report, never hide one.
const DECL_RE = /^(?:export\s+(?:default\s+)?)?(const|let|var|class|function|async\s+function)\s+([A-Za-z_$][\w$]*)/gm;

// Blanks out the inside of strings, template literals and comments, keeping the
// newlines so line structure survives. Without this the scanner reads shader
// source as JavaScript: a GLSL `const float EPS = 0.002;` sitting at column 0
// inside a template literal looks exactly like a top-level declaration named
// `float`, and the build refuses to produce a page over a collision that is not
// there. The existing shaders were only safe because they happened to be
// indented.
function maskLiterals(code) {
    let out = "";
    let i = 0;
    // Inside a template literal, `${` drops back into code; the stack counts
    // braces so the matching `}` returns to the template.
    const stack = [];
    let state = "code";
    let depth = 0;

    const keep = (ch) => { out += ch; };
    const blank = (ch) => { out += ch === "\n" ? "\n" : " "; };

    while (i < code.length) {
        const ch = code[i];
        const next = code[i + 1];

        if (state === "code") {
            if (ch === "/" && next === "/") { state = "line"; blank(ch); i++; continue; }
            if (ch === "/" && next === "*") { state = "block"; blank(ch); i++; continue; }
            if (ch === "'" || ch === '"') { state = ch; keep(ch); i++; continue; }
            if (ch === "`") { state = "template"; keep(ch); i++; continue; }
            if (ch === "}" && stack.length > 0 && depth === 0) {
                state = stack.pop();
                blank(ch);
                i++;
                continue;
            }
            if (ch === "{") depth++;
            if (ch === "}") depth--;
            keep(ch);
            i++;
            continue;
        }

        if (state === "line") {
            if (ch === "\n") state = "code";
            blank(ch);
            i++;
            continue;
        }
        if (state === "block") {
            if (ch === "*" && next === "/") { state = "code"; blank(ch); blank(next); i += 2; continue; }
            blank(ch);
            i++;
            continue;
        }
        if (state === "'" || state === '"') {
            if (ch === "\\") { blank(ch); blank(next ?? ""); i += 2; continue; }
            if (ch === state) { state = "code"; keep(ch); i++; continue; }
            blank(ch);
            i++;
            continue;
        }
        // template
        if (ch === "\\") { blank(ch); blank(next ?? ""); i += 2; continue; }
        if (ch === "`") { state = "code"; keep(ch); i++; continue; }
        if (ch === "$" && next === "{") {
            stack.push("template");
            state = "code";
            depth = 0;
            blank(ch); blank(next);
            i += 2;
            continue;
        }
        blank(ch);
        i++;
    }
    return out;
}

function topLevelNames(code) {
    const names = [];
    const masked = maskLiterals(code);
    DECL_RE.lastIndex = 0;
    let m;
    while ((m = DECL_RE.exec(masked)) !== null) names.push({ kind: m[1], name: m[2] });
    return names;
}

// --- Duplicate keys ------------------------------------------------------
//
// Una clave repetida dentro de un mismo literal de objeto no es un error en
// JavaScript: gana la última, en silencio. Eso costó dos cacerías en este
// proyecto, las dos en el mismo objeto —el handle de depuración de Las Salas,
// que tiene cien entradas— y las dos veces el síntoma fue una propiedad que
// devolvía algo razonable pero de otra cosa. `node --check` no dice nada,
// porque es JavaScript perfectamente válido.
//
// Se lee el código con las cadenas y los comentarios en blanco, se lleva la
// cuenta de en qué llave estamos, y se apunta cada `nombre:`, `get nombre()` y
// `set nombre()` cuyo carácter anterior sea `{`, `,` o principio de línea. Esa
// condición es la que deja fuera un `a ? b : c`, un `case FOO:`, una llamada
// dentro de un bloque y una desestructuración con valores por defecto.
function duplicateKeys(code) {
    const masked = maskLiterals(code);
    const marcas = [];
    const re = /(?:^|[{,])(?:\s*)(?:(get|set)\s+)?([A-Za-z_$][\w$]*)\s*(:|\()/gm;
    let m;
    while ((m = re.exec(masked)) !== null) {
        if (m[3] === "(" && !m[1]) continue;              // es una llamada, no una clave
        // El índice del nombre, no el del carácter que lo precede.
        marcas.push({ i: m.index + m[0].indexOf(m[2]), tipo: m[1] || "", nombre: m[2] });
    }

    const pila = [new Map()];
    const malas = [];
    let k = 0;
    let linea = 1;
    for (let i = 0; i < masked.length; i++) {
        const c = masked[i];
        if (c === "\n") linea++;
        else if (c === "{") pila.push(new Map());
        else if (c === "}" && pila.length > 1) pila.pop();
        while (k < marcas.length && marcas[k].i < i) k++;
        if (k < marcas.length && marcas[k].i === i) {
            const { tipo, nombre } = marcas[k];
            // Un getter y un setter del mismo nombre conviven; dos getters no.
            const clave = tipo === "set" ? `set ${nombre}` : nombre;
            const scope = pila[pila.length - 1];
            if (scope.has(clave)) malas.push({ nombre: clave, linea, antes: scope.get(clave) });
            else scope.set(clave, linea);
            k++;
        }
    }
    return malas;
}

// --- Public exports ------------------------------------------------------
// Walks the re-export chain from an entry to work out which global each public
// name refers to. Used to build the library's export list, and to prove every
// advertised name actually exists in the bundle.

async function defaultExportName(rel, cache) {
    const code = await readModule(rel, cache);
    const declared = code.match(/^export\s+default\s+(?:class|function|async\s+function)\s+([A-Za-z_$][\w$]*)/m);
    if (declared) return declared[1];
    const referenced = code.match(/^export\s+default\s+([A-Za-z_$][\w$]*)\s*;/m);
    return referenced ? referenced[1] : null;
}

async function publicExports(rel, cache, seen = new Set()) {
    if (seen.has(rel)) return new Map();
    seen.add(rel);
    const code = await readModule(rel, cache);
    const map = new Map(); // public name -> global name

    // Names this module declares and exports itself.
    for (const m of code.matchAll(/^export\s+(?:const|let|var|class|function|async\s+function)\s+([A-Za-z_$][\w$]*)/gm)) {
        map.set(m[1], m[1]);
    }

    // A local `export { A as B };` — no `from`. The clause is stripped from the
    // bundle, so without this the public name B would point at nothing and the
    // check below would report it as missing with no hint as to why.
    for (const m of code.matchAll(/^export\s*\{([^}]*)\}\s*;?\s*$/gm)) {
        for (const part of m[1].split(",")) {
            const piece = part.trim();
            if (!piece) continue;
            const [local, exported = local] = piece.split(/\s+as\s+/).map((t) => t.trim());
            map.set(exported, local);
        }
    }

    REEXPORT_RE.lastIndex = 0;
    let m;
    while ((m = REEXPORT_RE.exec(code)) !== null) {
        const [, clause, spec] = m;
        if (!isLocal(spec)) continue;
        const target = resolveSpec(rel, spec);
        if (clause === "*") {
            for (const [pub, global] of await publicExports(target, cache, seen)) map.set(pub, global);
            continue;
        }
        for (const part of clause.slice(1, -1).split(",")) {
            const piece = part.trim();
            if (!piece) continue;
            const [local, exported = local] = piece.split(/\s+as\s+/).map((s) => s.trim());
            map.set(exported, local === "default" ? await defaultExportName(target, cache) : local);
        }
    }
    return map;
}

// --- Assembly ------------------------------------------------------------

async function bundle(entry, cache, label) {
    const { order, cycles } = await moduleOrder(entry, cache);
    if (cycles.length) {
        throw new Error(`${label}: ciclo de imports\n  ${cycles.join("\n  ")}`);
    }

    const seen = new Map(); // name -> file that declared it
    const problems = [];
    const repetidas = [];
    const parts = [];

    for (const rel of order) {
        const stripped = stripModuleSyntax(await readModule(rel, cache));
        for (const d of duplicateKeys(stripped)) {
            repetidas.push(`${d.nombre} — ${rel}:${d.linea}, ya estaba en la línea ${d.antes}`);
        }
        for (const { kind, name } of topLevelNames(stripped)) {
            if (seen.has(name)) {
                problems.push(`${name} (${kind}) — ${rel} y ${seen.get(name)}`);
            } else {
                seen.set(name, rel);
            }
        }
        const body = stripped.trim();
        if (body) parts.push(`// ===== ${rel} =====\n${body}`);
    }

    if (repetidas.length) {
        throw new Error(
            `${label}: claves repetidas dentro de un mismo objeto.\n` +
            `JavaScript no se queja: se queda con la última, en silencio. Dos\n` +
            `veces en este proyecto eso fue una propiedad que devolvía algo\n` +
            `razonable pero de otra cosa.\n\n  ` +
            repetidas.join("\n  "),
        );
    }

    if (problems.length) {
        throw new Error(
            `${label}: nombres duplicados en el ámbito global del bundle.\n` +
            `En un <script> plano dos declaraciones con el mismo nombre son un\n` +
            `SyntaxError (const/class) o un solapamiento silencioso (function).\n\n  ` +
            problems.join("\n  "),
        );
    }

    const code = parts.join("\n\n");

    // Does the bundle actually parse? The duplicate-name scan above reads the
    // code as text, and text can be wrong in ways reading it will not catch.
    // Three times in this project a stray backtick inside a GLSL template
    // literal ended the literal early, turning shader source into JavaScript:
    // every module passed `node --check` on its own, the build was happy, and
    // the page died on load with a syntax error about a word out of a shader.
    // Parsing the thing that actually ships is one line and catches all of it.
    try {
        new vm.Script(code, { filename: `${label} (bundle)` });
    } catch (error) {
        throw new Error(
            `${label}: el bundle no es JavaScript válido.\n` +
            `Suele ser una comilla invertida dentro de un literal de plantilla\n` +
            `—en un shader, por ejemplo— que lo cierra antes de tiempo.\n\n  ` +
            String(error.message),
        );
    }

    return { code, modules: order, names: seen };
}

function page({ title, modules, code, glMatrix }) {
    return `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <!--
        GENERATED FILE — do not edit by hand.
        Source: ${modules.join(", ")} + vendor/gl-matrix-min.js
        Regenerate with: node tools/build.mjs
        This file is fully self-contained: open it directly in any browser.
    -->
</head>
<body>
    <script>${glMatrix}</script>
    <script>
${code}
    </script>
</body>
</html>
`;
}

// --- Run -----------------------------------------------------------------

const cache = new Map();
const glMatrix = await readFile(join(root, "vendor/gl-matrix-min.js"), "utf8");
const written = [];

async function emit(rel, contents) {
    if (CHECK_ONLY) return;
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), contents, "utf8");
    written.push([rel, Math.round(contents.length / 1024)]);
}

// The library, first: if the public surface is broken every page is suspect.
{
    const { code, modules, names } = await bundle(LIBRARY.entry, cache, "dist/raptor.js");
    const exports = await publicExports(LIBRARY.entry, cache);

    const missing = [...exports].filter(([, global]) => !global || !names.has(global));
    if (missing.length) {
        throw new Error(
            "La API pública anuncia nombres que el bundle no declara:\n  " +
            missing.map(([pub, global]) => `${pub} → ${global || "(export default sin nombre)"}`).join("\n  "),
        );
    }

    const clause = [...exports]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([pub, global]) => (pub === global ? pub : `${global} as ${pub}`))
        .join(",\n    ");

    const banner = `// Raptor ${JSON.parse(await readFile(join(root, "package.json"), "utf8")).version} — GENERADO por tools/build.mjs, no editar a mano.\n` +
        `// Fuente: ${LIBRARY.entry} y sus dependencias (${modules.length} módulos).\n`;

    await emit("dist/raptor.js", `${banner}\n${code}\n\nexport {\n    ${clause},\n};\n`);

    // The same bundle for a plain <script src>: no modules, one global.
    await emit("dist/raptor.global.js",
        `${banner}// Uso: <script src="raptor.global.js"></script> y luego window.${LIBRARY.name}.\n` +
        `(function (root) {\n"use strict";\n\n${code}\n\n` +
        `root.${LIBRARY.name} = {\n    ${[...exports.keys()].sort().map((k) => `${k}: ${exports.get(k)}`).join(",\n    ")},\n};\n` +
        `})(typeof globalThis !== "undefined" ? globalThis : this);\n`);

    console.log(`API pública: ${exports.size} nombres desde ${modules.length} módulos`);
}

for (const spec of PAGES) {
    const { code, modules } = await bundle(spec.entry, cache, spec.out);
    await emit(spec.out, page({ ...spec, modules, code, glMatrix }));
    if (CHECK_ONLY) console.log(`ok ${spec.out.padEnd(12)} ${modules.length} módulos`);
}

if (CHECK_ONLY) {
    console.log("\nSin duplicados ni ciclos. Nada escrito (--check).");
} else {
    for (const [rel, kb] of written) console.log("Wrote %s (%d KB)", rel, kb);
}
