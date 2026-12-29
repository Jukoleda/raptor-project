// Walking around from the inside.
//
// The framework has a tank controller (throttle and steering, hull turns in
// place) and a chase camera, and neither is what a first-person game needs. The
// difference is not the maths, it is where the eyes are: here the camera *is*
// the player, the mouse turns the head rather than orbiting a subject, and
// walking forward means the direction you are looking, flattened.
//
//     const player = new FirstPerson({ position: { x: 0, y: 1.6, z: 0 } });
//     player.bindMouse(canvas);          // pointer lock + mirada
//     player.update(dt, { keyboard, solids });
//     camera.lookFrom(player.eye, player.lookTarget);
//
// Three things here are not obvious and all three are bugs if you get them
// wrong:
//
//   - **Pitch is clamped just short of vertical.** Look exactly straight up and
//     the view direction becomes parallel to "up", the look-at matrix collapses
//     and the world spins through a whole turn in one frame.
//   - **Movement is normalised before it is scaled.** Holding forward and left
//     together is two unit vectors added, which is 1.41 long: diagonal running
//     is the oldest speed exploit there is.
//   - **Collision resolves one axis at a time.** Testing the whole move at once
//     means a wall you brush at an angle stops you dead; axis by axis, the
//     blocked component is dropped and the other survives, which is what
//     sliding along a wall is.
//
// The world it collides against is a list of axis-aligned boxes, because that
// is what a building is made of and because the renderer that goes with this
// traces against the very same list.

import { clamp, DEG_TO_RAD } from "../math/angles.js";

const TAU = Math.PI * 2;

export default class FirstPerson {
    constructor({
        position = { x: 0, y: 0, z: 0 },   // feet, not eyes
        yaw = 0,                           // degrees, 0 looks along +Z
        pitch = 0,                         // degrees, positive looks up
        eyeHeight = 1.62,
        radius = 0.3,                      // how wide the body is, for collision
        speed = 3.2,                       // metres per second, walking
        runSpeed = 6.0,
        sensitivity = 0.12,                // degrees per pixel of mouse
        maxPitch = 87,
        bounds = null,                     // optional { minX, maxX, minZ, maxZ }
    } = {}) {
        this.position = { ...position };
        this.yaw = yaw;
        this.pitch = pitch;
        this.eyeHeight = eyeHeight;
        this.radius = radius;
        this.speed = speed;
        this.runSpeed = runSpeed;
        this.sensitivity = sensitivity;
        this.maxPitch = maxPitch;
        this.bounds = bounds;

        // True on any frame the player actually moved or turned. A renderer
        // that accumulates over time needs to know, and asking "did anything
        // change" is cheaper for everyone than diffing a matrix.
        this.moved = false;
        this.velocity = { x: 0, z: 0 };

        this._unbindMouse = null;
        this._look = { x: 0, y: 0 };   // mouse delta waiting to be applied
    }

    // Where the eyes are, which is what the camera wants.
    get eye() {
        return { x: this.position.x, y: this.position.y + this.eyeHeight, z: this.position.z };
    }

    // Unit vector the player is looking along.
    get direction() {
        const yaw = this.yaw * DEG_TO_RAD;
        const pitch = this.pitch * DEG_TO_RAD;
        const cosPitch = Math.cos(pitch);
        return {
            x: Math.sin(yaw) * cosPitch,
            y: Math.sin(pitch),
            z: Math.cos(yaw) * cosPitch,
        };
    }

    // The same, flattened: walking forward does not mean walking into the floor
    // because you happened to be looking down at it.
    get forward() {
        const yaw = this.yaw * DEG_TO_RAD;
        return { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    }

    // cross(forward, worldUp). Worth deriving rather than guessing the signs:
    // with +Y up and a right-handed world, standing at the origin looking along
    // +Z puts +X on your *left*, so "right" at yaw 0 is −X and not +X. Get this
    // backwards and D strafes left, which reads as the mouse being inverted.
    get right() {
        const yaw = this.yaw * DEG_TO_RAD;
        return { x: -Math.cos(yaw), y: 0, z: Math.sin(yaw) };
    }

    // A point to aim a camera at. Any distance works; one unit keeps the
    // numbers small.
    get lookTarget() {
        const eye = this.eye;
        const dir = this.direction;
        return { x: eye.x + dir.x, y: eye.y + dir.y, z: eye.z + dir.z };
    }

    // Turns the head. `dx`/`dy` are mouse pixels, as a pointer-lock event gives
    // them. Screen y grows downward and looking up is positive, hence the sign.
    look(dx, dy) {
        return this.turn(-dx * this.sensitivity, -dy * this.sensitivity);
    }

    // The same thing in degrees rather than mouse pixels. A thumbstick produces
    // a *rate*, not a displacement, so it wants to say "twelve degrees this
    // frame" without first converting that into imaginary pixels.
    turn(dYaw, dPitch) {
        this.yaw += dYaw;
        this.pitch = clamp(this.pitch + dPitch, -this.maxPitch, this.maxPitch);
        // Kept in (-180, 180] so a readout does not creep to 3600°.
        this.yaw = ((((this.yaw + 180) % 360) + 360) % 360) - 180;
        return this;
    }

    // Pointer lock on a canvas: click to capture the mouse, Escape to let go.
    // Returns an unbind function, also kept for `unbind()`.
    bindMouse(canvas, { onLockChange = null } = {}) {
        const onMove = (e) => {
            if (document.pointerLockElement !== canvas) return;
            this._look.x += e.movementX || 0;
            this._look.y += e.movementY || 0;
        };
        const onClick = () => {
            if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
                // Some browsers return a promise that rejects when the gesture
                // is not trusted; there is nothing to do about it but not throw.
                try { Promise.resolve(canvas.requestPointerLock()).catch(() => {}); } catch { /* older browsers */ }
            }
        };
        const onLock = () => onLockChange && onLockChange(document.pointerLockElement === canvas);

        canvas.addEventListener("mousemove", onMove);
        canvas.addEventListener("click", onClick);
        document.addEventListener("pointerlockchange", onLock);

        if (this._unbindMouse) this._unbindMouse();
        this._unbindMouse = () => {
            canvas.removeEventListener("mousemove", onMove);
            canvas.removeEventListener("click", onClick);
            document.removeEventListener("pointerlockchange", onLock);
            this._unbindMouse = null;
        };
        return this._unbindMouse;
    }

    get locked() {
        return typeof document !== "undefined" && !!document.pointerLockElement;
    }

    unbind() {
        if (this._unbindMouse) this._unbindMouse();
        return this;
    }

    // One frame. `keyboard` is the framework's Keyboard; `solids` is a list of
    // { min: {x,y,z}, max: {x,y,z} } the body cannot walk through. `move` lets a
    // caller drive it from somewhere else entirely (a touch stick, a replay).
    update(dt, { keyboard = null, solids = [], move = null, run = false } = {}) {
        const before = { x: this.position.x, z: this.position.z, yaw: this.yaw, pitch: this.pitch };

        // Mouse movement is collected by the event and spent here, so a frame
        // that received three events turns once, by their sum.
        if (this._look.x || this._look.y) {
            this.look(this._look.x, this._look.y);
            this._look.x = 0;
            this._look.y = 0;
        }

        let strafe = 0;
        let ahead = 0;
        if (move) {
            strafe = move.x || 0;
            ahead = move.z || 0;
        } else if (keyboard) {
            strafe = keyboard.axis(["a", "ArrowLeft"], ["d", "ArrowRight"]);
            ahead = keyboard.axis(["s", "ArrowDown"], ["w", "ArrowUp"]);
            run = run || keyboard.isDown("Shift");
        }

        if (strafe !== 0 || ahead !== 0) {
            const forward = this.forward;
            const right = this.right;
            let dx = right.x * strafe + forward.x * ahead;
            let dz = right.z * strafe + forward.z * ahead;
            // Normalise *then* scale: forward and left together would otherwise
            // be 41% faster than either alone.
            const length = Math.hypot(dx, dz) || 1;
            const step = (run ? this.runSpeed : this.speed) * dt;
            dx = (dx / length) * step;
            dz = (dz / length) * step;
            this.velocity = { x: dx / (dt || 1), z: dz / (dt || 1) };
            this._move(dx, dz, solids);
        } else {
            this.velocity = { x: 0, z: 0 };
        }

        this.moved = this.position.x !== before.x || this.position.z !== before.z
            || this.yaw !== before.yaw || this.pitch !== before.pitch;
        return this;
    }

    // Axis at a time, so a blocked direction does not cancel the free one.
    _move(dx, dz, solids) {
        if (dx !== 0 && !this._blocked(this.position.x + dx, this.position.z, solids)) {
            this.position.x += dx;
        }
        if (dz !== 0 && !this._blocked(this.position.x, this.position.z + dz, solids)) {
            this.position.z += dz;
        }
        if (this.bounds) {
            this.position.x = clamp(this.position.x, this.bounds.minX, this.bounds.maxX);
            this.position.z = clamp(this.position.z, this.bounds.minZ, this.bounds.maxZ);
        }
    }

    // The body as a square of side 2·radius, against each box. Square rather
    // than circle on purpose: the walls are axis-aligned too, so the test is
    // four comparisons and the error is never visible.
    _blocked(x, z, solids) {
        const r = this.radius;
        const feet = this.position.y;
        const head = this.position.y + this.eyeHeight;
        for (const box of solids) {
            if (box.passable) continue;
            // A box entirely above the head or below the feet is scenery, not a
            // wall — that is what lets you walk under a doorway lintel.
            if (box.max.y <= feet + 0.05 || box.min.y >= head) continue;
            if (x + r <= box.min.x || x - r >= box.max.x) continue;
            if (z + r <= box.min.z || z - r >= box.max.z) continue;
            return true;
        }
        return false;
    }

    // Degrees, 0..360, for a compass readout.
    get heading() {
        return ((this.yaw % 360) + 360) % 360;
    }
}

export { TAU };
