// On-screen controls overlaid on the canvas, so a demo is playable on a phone.
//
// Two kinds of button, and the difference matters:
//
//   pedal — held down. Presses on pointerdown, releases on up/cancel/leave, and
//           grabs the pointer so sliding a finger off the button still counts
//           as released rather than sticking forever.
//   tap   — fires once on pointerdown. Deliberately not `click`: on touch that
//           waits ~300 ms, which feels broken on a fire button.
//
// A pedal writes into a `Keyboard`, so touch and keys land in the same held
// set and neither can fight the other — that bug (finger says go, key says
// stop) is exactly what this avoids.

import { el } from "../ui/dom.js";

export const PAD_STYLES = `
    .pad { position: absolute; display: flex; gap: 10px; align-items: flex-end; }
    .pad.left { left: 14px; bottom: 14px; }
    .pad.right { right: 14px; bottom: 14px; }
    .pad.top-left { left: 12px; top: 12px; align-items: flex-start; }
    .pad.top-right { right: 12px; top: 12px; align-items: flex-start; }
    .pad .col { display: flex; flex-direction: column; gap: 10px; }
    .tbtn {
        min-width: 62px; height: 62px; padding: 0 12px; border-radius: 12px;
        display: flex; align-items: center; justify-content: center;
        font-size: 20px; line-height: 1; color: #e6e6e6;
        background: rgba(38, 43, 51, .6); border: 1px solid rgba(255, 255, 255, .26);
        -webkit-backdrop-filter: blur(2px); backdrop-filter: blur(2px);
        touch-action: none; user-select: none; -webkit-user-select: none;
        -webkit-tap-highlight-color: transparent; cursor: pointer;
    }
    .tbtn.round { width: 60px; min-width: 0; padding: 0; border-radius: 50%; font-size: 22px; }
    .tbtn.small { min-width: 52px; height: 52px; font-size: 17px; border-radius: 10px; }
    .tbtn.label { font-size: 13px; font-weight: 700; letter-spacing: .04em; }
    .tbtn.on, .tbtn.round:active { background: rgba(74, 127, 181, .8); border-color: #7fb2e6; }
    .tbtn.off { opacity: .35; }

    /* An analogue stick. Buttons are fine for a tank and useless for a head:
       looking around wants a direction and a *rate*, not on and off. */
    .stick {
        position: absolute; bottom: 20px; width: 124px; height: 124px; border-radius: 50%;
        background: rgba(20, 26, 38, .34); border: 1px solid rgba(255, 255, 255, .22);
        touch-action: none; user-select: none; -webkit-user-select: none;
        -webkit-tap-highlight-color: transparent;
        display: none;
    }
    .stick.left { left: 20px; }
    .stick.right { right: 20px; }
    .stick.on { background: rgba(32, 44, 66, .46); border-color: rgba(255, 255, 255, .34); }
    .stick .knob {
        position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px;
        border-radius: 50%; background: rgba(198, 212, 240, .5);
        border: 1px solid rgba(255, 255, 255, .5);
        -webkit-backdrop-filter: blur(2px); backdrop-filter: blur(2px);
        transition: transform .08s ease-out;
    }
    .stick.on .knob { transition: none; background: rgba(214, 228, 255, .72); }
    /* Above the disc, not below it: below, the caption falls off the bottom of
       the screen on a phone, which is exactly where these live. */
    .stick .cap {
        position: absolute; left: 0; right: 0; top: -17px; text-align: center;
        font-size: 10px; letter-spacing: .09em; color: rgba(255, 255, 255, .45);
    }
    /* Only where a finger is the pointer. Two 124px discs on a desktop are in
       the way of the very thing they exist to help you look at. The "shown"
       class is the escape hatch for a touch screen that also reports a mouse. */
    @media (pointer: coarse) { .stick { display: block; } }
    .stick.shown { display: block; }

    /* Media pantalla, y el stick donde pongas el dedo.
       Un disco clavado en una esquina obliga a mirar la esquina antes de
       moverte: el pulgar tiene que encontrarlo. Una zona que ocupa medio lado
       y ancla el centro donde tocaste no se falla nunca, porque el centro es
       siempre donde está tu dedo. Empiezan debajo de la fila de datos para no
       comerse el engranaje ni la pantalla completa. */
    .zone {
        position: absolute; top: 76px; bottom: 0; width: 50%;
        touch-action: none; z-index: 1; display: none;
    }
    .zone.left { left: 0; }
    .zone.right { right: 0; }
    @media (pointer: coarse) { .zone { display: block; } }
    .zone.shown { display: block; }
    .zone .float {
        position: absolute; width: 140px; height: 140px; margin: -70px 0 0 -70px;
        border-radius: 50%; border: 2px solid rgba(255, 255, 255, .20);
        background: rgba(18, 24, 36, .34); opacity: 0;
        transition: opacity .12s ease; pointer-events: none;
    }
    .zone.on .float { opacity: 1; }
    .zone.boost .float { border-color: rgba(255, 205, 140, .85); background: rgba(52, 36, 18, .42); }
    .zone .float .knob {
        position: absolute; left: 50%; top: 50%; width: 54px; height: 54px;
        margin: -27px 0 0 -27px; border-radius: 50%;
        background: rgba(214, 228, 255, .55); pointer-events: none;
    }
    /* Los botones van por encima de la zona: un pulgar que apunta a BENGALA no
       quiere además girar la cámara. */
    .pad { z-index: 3; }

    /* A pad of buttons meant for a thumb follows the same rule as the sticks:
       on a desktop it is in the way of the thing it exists to help you use. */
    .pad.touch-only { display: none; }
    @media (pointer: coarse) { .pad.touch-only { display: flex; } }
    .pad.touch-only.shown { display: flex; }

    @media (max-width: 720px) {
        .pad { gap: 8px; }
        .pad.left { left: 10px; bottom: 10px; }
        .pad.right { right: 10px; bottom: 10px; }
        .pad .col { gap: 8px; }
        .tbtn { min-width: 66px; height: 56px; font-size: 19px; padding: 0 8px; }
        .tbtn.round { width: 64px; min-width: 0; height: 64px; padding: 0; }
        .tbtn.small { min-width: 44px; height: 40px; font-size: 16px; }
    }
`;

export default class TouchPad {
    // `mount` is the positioned element the pads sit on (the #stage wrapper).
    // `keyboard` is optional: without one, pedals still report through `held`.
    constructor(mount, { keyboard = null } = {}) {
        this.mount = mount;
        this.keyboard = keyboard;
        this.held = keyboard ? keyboard.held : new Set();
        this.buttons = new Map();
    }

    // Creates a button element. `name` is how you look it up later.
    button(name, label, className = "") {
        const node = el("div", { className: `tbtn ${className}`.trim(), textContent: label });
        this.buttons.set(name, node);
        return node;
    }

    get(name) {
        return this.buttons.get(name);
    }

    // Places children into a pad anchored to a corner: "left", "right",
    // "top-left" or "top-right". Nested arrays become vertical columns.
    // `touchOnly` hides the pad where the pointer is not a finger, the same
    // way the sticks hide themselves, and `showSticks` reveals it alongside
    // them on a screen that reports both.
    pad(where, children, { touchOnly = false } = {}) {
        const nodes = children.map((child) =>
            Array.isArray(child) ? el("div", { className: "col" }, child) : child);
        const node = el("div", { className: `pad ${where}${touchOnly ? " touch-only" : ""}` }, nodes);
        this.mount.append(node);
        if (touchOnly) (this.touchPads ||= []).push(node);
        return node;
    }

    // Held button. `key` is what lands in the keyboard's held set; the button
    // gets the `on` class while pressed so it lights up.
    pedal(node, key, { onChange = null } = {}) {
        const set = (down) => {
            if (down) this.held.add(key); else this.held.delete(key);
            node.classList.toggle("on", down);
            if (onChange) onChange(down);
        };
        node.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            // Capture so a finger sliding off the button still releases it.
            if (node.setPointerCapture && e.pointerId != null) {
                try { node.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
            }
            set(true);
        });
        for (const ev of ["pointerup", "pointercancel", "pointerleave"]) {
            node.addEventListener(ev, () => set(false));
        }
        return node;
    }

    // One-shot button. Fires on pointerdown, not click — touch delays click.
    tap(node, handler) {
        node.addEventListener("pointerdown", (e) => { e.preventDefault(); handler(e); });
        return node;
    }

    // Reflects state back onto a button: lit, or dimmed when unavailable.
    setActive(name, active) {
        this.get(name)?.classList.toggle("on", !!active);
        return this;
    }

    // Media pantalla, y el stick donde pongas el dedo.
    //
    // Un disco clavado en una esquina obliga a encontrarlo antes de moverte, y
    // en un juego a oscuras eso significa mirar el pulgar en vez de la sala.
    // Esta versión no tiene sitio: toca donde quieras de su mitad y el centro
    // queda ahí; a partir de ahí se lee lo que te alejaste de donde tocaste.
    //
    // `doubleTap` enciende `boosted` cuando el gesto empezó con dos toques
    // seguidos. Es lo mismo que mantener el dedo, sólo que avisando primero —
    // en un teléfono no hay ninguna tecla que apretar a la vez.
    zoneStick(where = "left", {
        label = "",
        deadZone = 0.14,
        radius = 70,
        doubleTap = false,
        tapWindow = 300,     // ms entre el primer toque y el segundo
        tapHold = 260,       // ms que puede durar un toque y seguir siendo toque
        tapSlack = 26,       // px que puede moverse un toque y seguir contando
    } = {}) {
        const knob = el("div", { className: "knob" });
        const disc = el("div", { className: "float" }, [knob]);
        const node = el("div", { className: `zone ${where}` }, [disc]);
        if (label) node.setAttribute("aria-label", label);
        this.mount.append(node);

        // Las dos ventanas de tiempo del doble toque, pero en fotogramas y no
        // sólo en milisegundos.
        //
        // Un toque se mide con los sellos de tiempo de pointerdown y pointerup,
        // y esos eventos los entrega el hilo principal: mientras dura un
        // fotograma, el hilo está ocupado y los eventos esperan. Con 300 ms de
        // ventana sobre un fotograma de 16 ms sobra sitio; sobre uno de 140 ms
        // la ventana son dos fotogramas, y el gesto se vuelve imposible de
        // hacer. Medido en esta misma página: a 7 fps un toque de 70 ms se
        // entrega como uno de 478, y a 0,2 fps como uno de 17.600.
        //
        // Así que el mínimo sube con el fotograma. `pace` lo pone al día desde
        // fuera, porque quien sabe lo que cuesta un fotograma es la aplicación,
        // no el panel táctil.
        let frameMs = 16;
        const ventana = () => Math.max(tapWindow, 6 * frameMs);
        const aguante = () => Math.max(tapHold, 5 * frameMs);

        const handle = {
            node, x: 0, y: 0, active: false, boosted: false,
            get magnitude() { return Math.hypot(this.x, this.y); },
            // Cuánto está costando un fotograma, en milisegundos.
            pace(ms) { if (ms > 0 && Number.isFinite(ms)) frameMs = ms; },
            get tapWindow() { return ventana(); },
            get tapHold() { return aguante(); },
        };
        let pointerId = null;
        let originX = 0;
        let originY = 0;
        let downAt = 0;
        let downX = 0;
        let downY = 0;
        let lastTapAt = 0;
        let lastTapX = 0;
        let lastTapY = 0;

        const place = (cx, cy) => {
            const dx = cx - originX;
            const dy = cy - originY;
            const distance = Math.hypot(dx, dy);
            const scale = distance > radius ? radius / distance : 1;
            const kx = dx * scale;
            const ky = dy * scale;
            knob.style.transform = `translate(${kx}px, ${ky}px)`;
            let nx = kx / radius;
            let ny = ky / radius;
            if (Math.hypot(nx, ny) < deadZone) { nx = 0; ny = 0; }
            handle.x = nx;
            handle.y = ny;
        };

        const release = () => {
            pointerId = null;
            handle.active = false;
            handle.boosted = false;
            handle.x = 0;
            handle.y = 0;
            knob.style.transform = "translate(0px, 0px)";
            node.classList.remove("on", "boost");
        };

        node.addEventListener("pointerdown", (event) => {
            if (pointerId !== null) return;      // ya hay un dedo en esta mitad
            event.preventDefault();
            pointerId = event.pointerId;
            handle.active = true;
            originX = event.clientX;
            originY = event.clientY;
            downAt = event.timeStamp;
            downX = event.clientX;
            downY = event.clientY;

            if (doubleTap
                && event.timeStamp - lastTapAt < ventana()
                && Math.hypot(event.clientX - lastTapX, event.clientY - lastTapY) < tapSlack * 3) {
                handle.boosted = true;
                node.classList.add("boost");
            }

            const rect = node.getBoundingClientRect();
            disc.style.left = `${event.clientX - rect.left}px`;
            disc.style.top = `${event.clientY - rect.top}px`;
            knob.style.transform = "translate(0px, 0px)";
            node.classList.add("on");
            if (node.setPointerCapture) {
                try { node.setPointerCapture(event.pointerId); } catch { /* older browsers */ }
            }
        });

        node.addEventListener("pointermove", (event) => {
            if (pointerId !== event.pointerId || !handle.active) return;
            event.preventDefault();
            place(event.clientX, event.clientY);
        });

        for (const name of ["pointerup", "pointercancel", "pointerleave"]) {
            node.addEventListener(name, (event) => {
                if (pointerId !== null && event.pointerId !== pointerId) return;
                // Un toque corto y quieto cuenta como el primero de un doble.
                // Uno que arrastró no: arrastrar es moverse, y el segundo toque
                // de un doble tiene que ser una intención aparte.
                const corto = event.timeStamp - downAt < aguante();
                const quieto = Math.hypot(event.clientX - downX, event.clientY - downY) < tapSlack;
                if (doubleTap && corto && quieto && !handle.boosted) {
                    lastTapAt = event.timeStamp;
                    lastTapX = downX;
                    lastTapY = downY;
                } else {
                    lastTapAt = 0;
                }
                release();
            });
        }

        this.sticks = this.sticks || [];
        this.sticks.push(handle);
        return handle;
    }

    // An analogue stick anchored to a bottom corner. Returns a live handle whose
    // `x` and `y` are −1..1, with y positive downward to match every other
    // pointer coordinate in the browser — a caller that wants "up is forward"
    // negates it once, which is better than this being the one place in the
    // framework where the axis is upside down.
    //
    // The knob follows the finger out to the rim and no further, and snaps back
    // on release. The pointer is captured, so sliding off the disc keeps
    // steering instead of dropping to neutral mid-turn.
    stick(where = "left", { label = "", deadZone = 0.12 } = {}) {
        const knob = el("div", { className: "knob" });
        const node = el("div", { className: `stick ${where}` }, label ? [knob, el("div", { className: "cap", textContent: label })] : [knob]);
        this.mount.append(node);

        const handle = { node, knob, x: 0, y: 0, active: false, get magnitude() { return Math.hypot(this.x, this.y); } };
        let pointerId = null;

        const place = (dx, dy, radius) => {
            const distance = Math.hypot(dx, dy);
            // Clamped to the rim: past the edge it keeps the direction and stops
            // gaining magnitude, which is what a real stick does.
            const scale = distance > radius ? radius / distance : 1;
            const kx = dx * scale;
            const ky = dy * scale;
            knob.style.transform = `translate(${kx}px, ${ky}px)`;

            let nx = kx / radius;
            let ny = ky / radius;
            // A dead zone, because a thumb resting on the disc is not an input
            // and a camera that drifts on its own is maddening.
            const magnitude = Math.hypot(nx, ny);
            if (magnitude < deadZone) { nx = 0; ny = 0; }
            handle.x = nx;
            handle.y = ny;
        };

        const release = () => {
            pointerId = null;
            handle.active = false;
            handle.x = 0;
            handle.y = 0;
            knob.style.transform = "translate(0px, 0px)";
            node.classList.remove("on");
        };

        node.addEventListener("pointerdown", (event) => {
            event.preventDefault();
            pointerId = event.pointerId;
            handle.active = true;
            node.classList.add("on");
            if (node.setPointerCapture) {
                try { node.setPointerCapture(event.pointerId); } catch { /* older browsers */ }
            }
            const rect = node.getBoundingClientRect();
            place(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2), rect.width / 2);
        });
        node.addEventListener("pointermove", (event) => {
            if (pointerId !== event.pointerId || !handle.active) return;
            event.preventDefault();
            const rect = node.getBoundingClientRect();
            place(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2), rect.width / 2);
        });
        for (const name of ["pointerup", "pointercancel", "pointerleave"]) {
            node.addEventListener(name, (event) => {
                if (pointerId !== null && event.pointerId !== pointerId) return;
                release();
            });
        }

        this.sticks = this.sticks || [];
        this.sticks.push(handle);
        return handle;
    }

    // Forces the sticks visible on a screen that reports a mouse as well as a
    // touch panel, where `pointer: coarse` does not match.
    // Reveals every control that is for a thumb: the sticks, and any pad built
    // with `touchOnly`. The escape hatch for a touch screen that also reports a
    // mouse, and so never matches `pointer: coarse`.
    showSticks(on = true) {
        for (const handle of this.sticks || []) handle.node.classList.toggle("shown", on);
        for (const node of this.touchPads || []) node.classList.toggle("shown", on);
        return this;
    }

    setEnabled(name, enabled) {
        this.get(name)?.classList.toggle("off", !enabled);
        return this;
    }

    setLabel(name, label) {
        const node = this.get(name);
        if (node) node.textContent = label;
        return this;
    }
}
