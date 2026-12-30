// An edge-avoiding à-trous filter — the denoiser.
//
// A path tracer's problem is not that its answer is wrong, it is that one
// sample of the answer is extremely noisy, and averaging enough samples to hide
// that takes seconds. A denoiser attacks the other side: it makes four samples
// *look* like sixty, by spending a few texture reads instead of a few hundred
// ray-box tests. That is the trade that makes real-time path tracing possible
// at all, and it is why a path-traced game can run when this demo, sample for
// sample, cannot.
//
// The filter is a blur, which is the one thing you must not do to a rendered
// image: blur it and you lose the edges that make it legible. What saves it is
// that the blur is *guided*. Each neighbour's weight is multiplied by how much
// it looks like the centre pixel in ways that have nothing to do with noise:
//
//   - the **normal**, so the filter never pulls one wall's light across a
//     corner onto another wall facing a different way;
//   - the **depth**, so it never pulls a far room through a doorway onto the
//     near wall beside it;
//   - the **colour** itself, loosely, so a hard shadow edge survives.
//
// The normal and the depth come from a buffer the tracer fills with one primary
// ray, which is cheap and, while the camera is still, does not change at all.
//
// "À-trous" — with holes — is the trick that makes a wide filter affordable.
// Instead of one pass over a 17×17 neighbourhood (289 reads), it runs three
// passes over a 5×5 whose taps are 1, then 2, then 4 pixels apart: 75 reads for
// the same reach. The holes in the early passes are filled in by the later
// ones, because what the first pass wrote is itself an average of its own
// neighbours.

export const ATROUS_PASSES = 3;

export const ATROUS_FRAGMENT = `
precision highp float;

varying vec2 vUv;

uniform sampler2D uImage;       // lo acumulado, o la salida de la pasada anterior
uniform sampler2D uGuide;       // rgb = normal del primer impacto, a = distancia
uniform vec2 uResolution;
uniform float uStride;          // 1, 2, 4: la separación entre tomas de esta pasada
uniform float uPhiNormal;       // cuánto hay que parecerse en orientación
uniform float uPhiDepth;        // cuánto en distancia
uniform float uPhiColor;        // cuánto en color
uniform float uStrength;        // 0 = pasar de largo, 1 = filtrar entero

// The B3 spline row — 1/16, 1/4, 3/8, 1/4, 1/16 — which is what makes repeated
// passes approximate a Gaussian instead of stacking box blurs into something
// square. GLSL ES 1.0 has no array initialisers, so it is a function.
float tap(int i) {
    int a = i < 0 ? -i : i;
    if (a == 0) return 0.375;
    if (a == 1) return 0.25;
    return 0.0625;
}

void main() {
    vec3 centre = texture2D(uImage, vUv).rgb;
    vec4 guide = texture2D(uGuide, vUv);

    // Nothing was hit here: this is the void past the window's edge, and it has
    // no normal to compare against. Leave it exactly as it is.
    if (guide.a < 0.0 || uStrength <= 0.0) {
        gl_FragColor = vec4(centre, texture2D(uImage, vUv).a);
        return;
    }

    float luma = dot(centre, vec3(0.2126, 0.7152, 0.0722));

    vec3 sum = vec3(0.0);
    float weightSum = 0.0;

    for (int dy = -2; dy <= 2; dy++) {
        for (int dx = -2; dx <= 2; dx++) {
            vec2 offset = vec2(float(dx), float(dy)) * uStride / uResolution;
            vec2 at = vUv + offset;
            // Outside the image there is nothing to average with, and clamping
            // would count the edge pixel several times over.
            if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) continue;

            vec4 g = texture2D(uGuide, at);
            if (g.a < 0.0) continue;

            vec3 c = texture2D(uImage, at).rgb;

            // Facing the same way? A corner between two walls is the case this
            // exists for: they touch, they are the same distance away, and
            // their light has nothing to do with each other.
            float alike = max(dot(guide.xyz, g.xyz), 0.0);
            float wNormal = pow(alike, uPhiNormal);

            // The same distance away? This is what stops a doorway from
            // smearing the far room onto the near wall. Scaled by distance,
            // because a 20 cm step matters a metre away and not twenty.
            float dDepth = abs(guide.a - g.a) / (uPhiDepth * max(guide.a, 1.0));
            float wDepth = exp(-dDepth * dDepth);

            // And roughly the same colour, which is the one that keeps a hard
            // shadow edge from softening into a gradient.
            //
            // Scaled by how bright the place is, not absolute. A path tracer's
            // noise is roughly proportional to the signal, so a fixed threshold
            // is loose where the image is bright and brutally tight where it is
            // dark — which is backwards. With a torch in a dark building that
            // is most of the screen: the corners stayed grainy at a hundred
            // samples while the lit wall was already clean.
            float dColour = distance(centre, c) / (uPhiColor * (0.08 + luma));
            float wColour = exp(-dColour * dColour);

            float w = tap(dx) * tap(dy) * wNormal * wDepth * wColour;
            sum += c * w;
            weightSum += w;
        }
    }

    vec3 filtered = weightSum > 1.0e-5 ? sum / weightSum : centre;
    // El alfa pasa SIN filtrar: lleva el detalle de la superficie, que es una
    // formula y no una muestra. Filtrarlo seria repartir las juntas por la
    // pared entera, que es justo lo que este canal existe para evitar.
    gl_FragColor = vec4(mix(centre, filtered, uStrength), texture2D(uImage, vUv).a);
}
`;
