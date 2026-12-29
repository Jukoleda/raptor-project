// One fragment shader, run over every pixel.
//
// The rasteriser the rest of the framework uses asks "where does this triangle
// land"; this asks the opposite question — for each pixel, what is there? That
// is the shape of a post-process, a gradient, a fractal, and of a ray tracer,
// which is why this file exists.
//
//     const pass = new ScreenPass(gl, FRAGMENT_SOURCE);
//     pass.set({ uTime: t, uResolution: [w, h], uScene: sceneTexture });
//     pass.draw(target);     // or pass.draw() for the canvas
//
// The geometry is two triangles covering clip space, and that is the whole
// vertex stage: no camera, no model matrix, nothing to get wrong. `vUv` arrives
// in the fragment shader as 0..1 across the target.
//
// Uniforms are discovered from the linked program rather than declared twice,
// so `set` takes whatever names the shader actually has and the two cannot
// drift apart. A name the shader does not use is ignored instead of throwing:
// GLSL compilers drop uniforms that do not affect the output, so a uniform can
// vanish for no reason worse than "you commented out the line that read it",
// and that should not be a crash.

const VERTEX_SOURCE = `
    attribute vec2 aPosition;
    varying vec2 vUv;
    void main() {
        vUv = aPosition * 0.5 + 0.5;
        gl_Position = vec4(aPosition, 0.0, 1.0);
    }
`;

// Two triangles over the whole of clip space.
const QUAD = new Float32Array([
    -1, -1, 1, -1, -1, 1,
    -1, 1, 1, -1, 1, 1,
]);

function compileScreen(gl, type, source, label) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        // The line numbers in the log are the ones in `source`, so give the
        // source back numbered: hunting line 143 of a template string by eye is
        // the worst part of writing shaders.
        const numbered = source.split("\n").map((line, i) => `${String(i + 1).padStart(4)} | ${line}`).join("\n");
        throw new Error(`Raptor: no compila el shader de pantalla (${label}): ${log}\n${numbered}`);
    }
    return shader;
}

export default class ScreenPass {
    constructor(context, fragmentSource, { vertexSource = VERTEX_SOURCE } = {}) {
        this.context = context;

        const gl = context;
        this.program = gl.createProgram();
        gl.attachShader(this.program, compileScreen(gl, gl.VERTEX_SHADER, vertexSource, "vértices"));
        gl.attachShader(this.program, compileScreen(gl, gl.FRAGMENT_SHADER, fragmentSource, "fragmentos"));
        gl.linkProgram(this.program);
        if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
            throw new Error(`Raptor: no enlaza el paso de pantalla: ${gl.getProgramInfoLog(this.program)}`);
        }

        this.buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);
        this.positionLocation = gl.getAttribLocation(this.program, "aPosition");

        // Name -> { location, type, size }, read back from the linked program.
        this.uniforms = new Map();
        const count = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < count; i++) {
            const info = gl.getActiveUniform(this.program, i);
            if (!info) continue;
            // An array uniform reports as "name[0]"; callers say "name".
            const name = info.name.replace(/\[0\]$/, "");
            this.uniforms.set(name, {
                location: gl.getUniformLocation(this.program, info.name),
                type: info.type,
                size: info.size,
            });
        }
        this._textureUnits = new Map();
    }

    get uniformNames() {
        return [...this.uniforms.keys()];
    }

    // Sets uniforms from a plain object. A WebGLTexture value is bound to its
    // own texture unit and the sampler is pointed at it, so a caller never has
    // to think about unit numbers.
    set(values) {
        const gl = this.context;
        gl.useProgram(this.program);
        for (const [name, value] of Object.entries(values)) {
            const uniform = this.uniforms.get(name);
            if (!uniform) continue;   // optimised away, or not in this shader
            this._apply(gl, name, uniform, value);
        }
        return this;
    }

    _apply(gl, name, uniform, value) {
        const { location, type } = uniform;

        if (value && typeof value === "object" && !Array.isArray(value) && !ArrayBuffer.isView(value)) {
            // A texture: give it a stable unit so repeated sets do not shuffle.
            if (!this._textureUnits.has(name)) this._textureUnits.set(name, this._textureUnits.size);
            const unit = this._textureUnits.get(name);
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, value.texture || value);
            gl.uniform1i(location, unit);
            return;
        }

        const array = Array.isArray(value) || ArrayBuffer.isView(value) ? value : null;
        switch (type) {
            case gl.FLOAT: array ? gl.uniform1fv(location, array) : gl.uniform1f(location, value); break;
            case gl.FLOAT_VEC2: gl.uniform2fv(location, array); break;
            case gl.FLOAT_VEC3: gl.uniform3fv(location, array); break;
            case gl.FLOAT_VEC4: gl.uniform4fv(location, array); break;
            case gl.INT:
            case gl.BOOL: array ? gl.uniform1iv(location, array) : gl.uniform1i(location, value); break;
            case gl.FLOAT_MAT3: gl.uniformMatrix3fv(location, false, array); break;
            case gl.FLOAT_MAT4: gl.uniformMatrix4fv(location, false, array); break;
            case gl.SAMPLER_2D: gl.uniform1i(location, value); break;
            default: break;
        }
    }

    // Draws the quad into `target`, or to the canvas when target is null.
    draw(target = null) {
        const gl = this.context;
        if (target) target.bind();
        else gl.bindFramebuffer(gl.FRAMEBUFFER, null);

        gl.useProgram(this.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.enableVertexAttribArray(this.positionLocation);
        gl.vertexAttribPointer(this.positionLocation, 2, gl.FLOAT, false, 0, 0);

        // A full-screen pass covers every pixel and owns them outright: depth
        // testing against whatever was there before would be the one thing it
        // must not do.
        const hadDepth = gl.isEnabled(gl.DEPTH_TEST);
        const hadCull = gl.isEnabled(gl.CULL_FACE);
        const hadBlend = gl.isEnabled(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.BLEND);

        gl.drawArrays(gl.TRIANGLES, 0, 6);

        if (hadDepth) gl.enable(gl.DEPTH_TEST);
        if (hadCull) gl.enable(gl.CULL_FACE);
        if (hadBlend) gl.enable(gl.BLEND);
        gl.disableVertexAttribArray(this.positionLocation);
        return this;
    }

    dispose() {
        const gl = this.context;
        gl.deleteBuffer(this.buffer);
        gl.deleteProgram(this.program);
        return this;
    }
}

// A texture built from numbers rather than an image: the way to give a shader
// more data than uniforms hold. `MAX_FRAGMENT_UNIFORM_VECTORS` is 4096 on a
// desktop and as low as 224 on a phone, so a scene of any size has to travel
// as pixels.
export function dataTexture(gl, { width, height, data, precision = "float" }) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // NEAREST, and nothing else: these texels are numbers, and interpolating
    // between two of them produces a value that was never in the data.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    if (precision === "float") {
        gl.getExtension("OES_texture_float");
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.FLOAT,
            data instanceof Float32Array ? data : new Float32Array(data));
    } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE,
            data instanceof Uint8Array ? data : new Uint8Array(data));
    }
    return texture;
}
