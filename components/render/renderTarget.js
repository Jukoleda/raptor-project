// Somewhere to draw that is not the screen.
//
// Everything in the framework so far has drawn straight to the canvas, which is
// enough until you want to *read back what you drew*. A path tracer needs
// exactly that: this frame's noisy estimate averaged with every frame before
// it, which means last frame has to still exist somewhere. So does blur, bloom,
// a minimap rendered in 3D, or a portal.
//
//     const target = new RenderTarget(gl, { width: 640, height: 360 });
//     target.bind();          // draws now land in target.texture
//     ...
//     RenderTarget.unbind(gl, canvas);
//
// The precision matters more than it looks. An 8-bit target holds 0..1 in 256
// steps, which is fine for a photograph and useless for *accumulating* light: a
// thousand samples averaged into 8 bits is a thousand samples quantised into 8
// bits, and the banding never goes away however long you wait. So this asks for
// float first, falls back to half float, and only then to bytes — and says
// which it got in `precision`, because a caller that needs to average should be
// able to tell the difference rather than quietly produce stripes.

const FLOAT_EXTENSIONS = ["OES_texture_float", "WEBGL_color_buffer_float"];
const HALF_EXTENSIONS = ["OES_texture_half_float", "EXT_color_buffer_half_float"];

function enable(gl, names) {
    let any = false;
    for (const name of names) any = !!gl.getExtension(name) || any;
    return any;
}

export default class RenderTarget {
    constructor(context, { width = 256, height = 256, precision = "float", filter = "nearest" } = {}) {
        this.context = context;
        this.width = Math.max(1, Math.floor(width));
        this.height = Math.max(1, Math.floor(height));
        this.filter = filter;
        this.wanted = precision;

        this.texture = null;
        this.framebuffer = null;
        this.precision = null;   // what it actually got: "float" | "half" | "byte"

        this._create();
    }

    // The candidate pixel types, best first, given what was asked for. Each is
    // tried for real — an extension being present is not the same as the driver
    // accepting that texture as a colour attachment.
    _candidates() {
        const gl = this.context;
        const list = [];
        if (this.wanted === "float") {
            if (enable(gl, FLOAT_EXTENSIONS)) list.push({ name: "float", type: gl.FLOAT });
        }
        if (this.wanted === "float" || this.wanted === "half") {
            const half = gl.getExtension("OES_texture_half_float");
            enable(gl, HALF_EXTENSIONS);
            if (half) list.push({ name: "half", type: half.HALF_FLOAT_OES });
        }
        list.push({ name: "byte", type: gl.UNSIGNED_BYTE });
        return list;
    }

    // Linear filtering of a float texture is its own extension, separate from
    // being allowed to *create* one. Without it the texture is incomplete, and
    // an incomplete texture does not fail loudly — it samples as solid black.
    // Spent an hour on that: an accumulation buffer that reads back black makes
    // a running average collapse to colour/n, so the picture got *dimmer* the
    // longer it was left to converge.
    _filterFor(type) {
        const gl = this.context;
        if (this.filter !== "linear") return gl.NEAREST;
        if (type === gl.FLOAT && !gl.getExtension("OES_texture_float_linear")) return gl.NEAREST;
        const half = gl.getExtension("OES_texture_half_float");
        if (half && type === half.HALF_FLOAT_OES && !gl.getExtension("OES_texture_half_float_linear")) {
            return gl.NEAREST;
        }
        return gl.LINEAR;
    }

    _create() {
        const gl = this.context;

        for (const candidate of this._candidates()) {
            const filter = this._filterFor(candidate.type);
            const texture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
            // Clamping, not repeat: a non-power-of-two target is the normal case
            // here, and repeat on one of those is incomplete in WebGL 1 — it
            // samples black and gives you nothing to debug.
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.width, this.height, 0,
                gl.RGBA, candidate.type, null);

            const framebuffer = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
            const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);

            if (complete) {
                this.texture = texture;
                this.framebuffer = framebuffer;
                this.type = candidate.type;
                this.precision = candidate.name;
                this.smoothed = filter === gl.LINEAR;
                return this;
            }
            gl.deleteFramebuffer(framebuffer);
            gl.deleteTexture(texture);
        }
        throw new Error("Raptor: ningún formato de textura sirve como destino de render");
    }

    // Draws from here on land in this target. The viewport has to move with it:
    // leaving it on the canvas size is the classic way to render a quarter of
    // the image into a corner and spend an afternoon on it.
    bind() {
        const gl = this.context;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        gl.viewport(0, 0, this.width, this.height);
        return this;
    }

    // Back to the canvas. `canvas` restores the viewport; without it the
    // viewport is left wherever the last bind put it.
    static unbind(gl, canvas = null) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (canvas) gl.viewport(0, 0, canvas.width, canvas.height);
    }

    // Same object, new size. The contents are gone — a resized accumulation
    // buffer has to start over anyway, since its pixels no longer mean the same
    // directions.
    resize(width, height) {
        const w = Math.max(1, Math.floor(width));
        const h = Math.max(1, Math.floor(height));
        if (w === this.width && h === this.height) return false;
        const gl = this.context;
        this.width = w;
        this.height = h;
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, this.type, null);
        return true;
    }

    // Fills the target with a colour, which for an accumulation buffer is how
    // you start over.
    clear(red = 0, green = 0, blue = 0, alpha = 1) {
        const gl = this.context;
        this.bind();
        gl.clearColor(red, green, blue, alpha);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return this;
    }

    dispose() {
        const gl = this.context;
        if (this.framebuffer) gl.deleteFramebuffer(this.framebuffer);
        if (this.texture) gl.deleteTexture(this.texture);
        this.framebuffer = null;
        this.texture = null;
        return this;
    }
}
