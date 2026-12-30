// Todo el sonido de Las Salas: los cuatro timbres y las dos máquinas de
// estado que los disparan.
//
// Vive aparte del renderizador porque no comparte nada con él. Estaba dentro
// de main.js y lo que se veía ahí era el desorden que delata a una mezcla: una
// declaración (`let thump`) con sus dos comentarios cien líneas por encima de
// la única función que la usa, porque algo nuevo se insertó en medio y los
// separó. Eso no pasa cuando cada timbre tiene su sitio.
//
// Ningún fichero que cargar. Las cuatro ondas se generan con un bucle la
// primera vez que hacen falta y se guardan: un `.wav` de un paso pesa más que
// todo este archivo, y una descarga que falla deja el juego mudo sin decirlo.

// Lo lejos que llega cada cosa, en metros. El roce es un aviso de que algo
// salió; el canto es la pista de dónde. El canto llega más lejos a propósito:
// es lo único que te dice cuántas hay antes de verlas.
export const SHUFFLE_CARRY = 26;
export const CHIRP_CARRY = 34;

// Metros entre pisada. El ritmo sale de la DISTANCIA y no del reloj: así va
// solo con lo rápido que vayas, corriendo o caminando, sin llevar dos relojes
// ni preguntar en qué modo estás. Y empujar contra una pared no suena, que con
// un reloj habría que acordarse de apagarlo.
export const STEP_EVERY = 0.78;

export function createSounds(audio) {
    const cache = new Map();

    // Genera una onda mono de `segundos` llamando a `muestra(t, i, rate)` por
    // cada muestra, y la guarda bajo `clave`. Los cuatro timbres eran el mismo
    // preámbulo de seis líneas —pedir el contexto, comprobar que existe,
    // calcular n, crear el búfer, sacar el canal— repetido cuatro veces.
    function onda(clave, segundos, muestra) {
        if (cache.has(clave)) return cache.get(clave);
        const ctx = audio.context;
        if (!ctx) return null;                  // sin audio todavía: se reintenta luego
        const n = Math.floor(ctx.sampleRate * segundos);
        const buf = ctx.createBuffer(1, n, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = muestra(i / n, i, ctx.sampleRate);
        cache.set(clave, buf);
        return buf;
    }

    // --- Los cuatro timbres --------------------------------------------------

    // Tu pisada. Un golpe en suelo duro es un impacto corto con algo de cuerpo
    // grave debajo, no un tono: casi todo ruido con envolvente, más una caída
    // de frecuencia muy breve.
    function pisada() {
        let fase = 0;
        return onda("paso", 0.22, (t, i, rate) => {
            fase += (2 * Math.PI * (150 - 90 * t)) / rate;
            const cuerpo = Math.sin(fase) * 0.35 * Math.exp(-t * 30);
            const roce = (Math.random() * 2 - 1) * Math.exp(-t * 16);
            return (cuerpo + roce * 0.5) * Math.exp(-t * 5);
        });
    }

    // El roce de una que se asoma. El tono baja de 96 a 42 Hz mientras suena:
    // un tono fijo se oye como una nota, uno que cae se oye como algo que tocó
    // el suelo. No quiere avisarte — quiere que gires la cabeza sin estar
    // seguro de por qué.
    function roce() {
        let fase = 0;
        return onda("roce", 0.5, (t, i, rate) => {
            fase += (2 * Math.PI * (96 - 54 * t)) / rate;
            const aire = (Math.random() * 2 - 1) * 0.22 * Math.exp(-t * 26);
            return (Math.sin(fase) * 0.8 + aire) * Math.exp(-t * 7);
        });
    }

    // El interruptor. Dos milisegundos de ruido y una campana corta: es la
    // única recompensa inmediata que el juego da por hacer lo que hay que
    // hacer.
    function chasquido() {
        return onda("clac", 0.12, (t, i, rate) => {
            const golpe = (Math.random() * 2 - 1) * Math.exp(-t * 180);
            const resorte = Math.sin((2 * Math.PI * 1900 * i) / rate) * Math.exp(-t * 55);
            return golpe * 0.9 + resorte * 0.25;
        });
    }

    // El canto. Una langosta no hace un tono: hace un TREN DE PULSOS. Frota
    // una pata contra el ala y cada diente del raspador da un golpe seco; lo
    // que se oye como «zumbido» son unos setenta de esos golpes por segundo.
    // El timbre sale del ritmo de los pulsos, no de la forma de onda — por eso
    // un seno con vibrato suena a sintetizador y esto suena a bicho.
    function canto(variante) {
        const v = variante % 3;
        const pulsos = [62, 74, 88][v];
        const tono = [2350, 2900, 3400][v];
        // Ráfagas: suena un rato, calla otro. Un zumbido continuo se vuelve
        // ruido de fondo y deja de significar nada en diez segundos.
        const rafaga = 0.32, silencio = 0.26;
        let fase = 0;
        return onda(`canto${v}`, 1.1, (t01, i, rate) => {
            const t = i / rate;
            const ciclo = t % (rafaga + silencio);
            if (ciclo > rafaga) return 0;
            // La envolvente de cada pulso: ataque instantáneo, caída corta.
            // Eso es un diente del raspador.
            const golpe = Math.exp(-((t * pulsos) % 1) * 13);
            fase += (2 * Math.PI * tono) / rate;
            // Ruido mezclado con el tono: una pata rascando no es una cuerda,
            // y el seno solo suena a flauta.
            const cuerpo = Math.sin(fase) * 0.55 + (Math.random() * 2 - 1) * 0.45;
            // Y la ráfaga entera entra y sale, que no empiece de un hachazo.
            const sobre = Math.min(1, ciclo / 0.05) * Math.min(1, (rafaga - ciclo) / 0.07);
            return cuerpo * golpe * sobre * 0.5;
        });
    }

    // --- Lo que los dispara --------------------------------------------------

    let stepsOn = true;
    let chirpOn = true;
    let chirpVolume = 0.5;
    let desdeElPaso = 0;
    let izquierda = false;
    const voces = new Map();           // sombra -> voz en bucle

    return {
        get stepsOn() { return stepsOn; },
        set stepsOn(v) { stepsOn = !!v; },
        get chirpOn() { return chirpOn; },
        get chirpVolume() { return chirpVolume; },
        set chirpVolume(v) {
            chirpVolume = Math.max(0, Math.min(1, v));
            chirpOn = chirpVolume > 0;
            if (!chirpOn) this.stopChirps();
            else for (const [, voz] of voces) voz.gain.gain.value = chirpVolume;
        },
        // Sólo para pruebas: cuántas voces en bucle hay abiertas.
        get voiceCount() { return voces.size; },

        // Cuánto avanzaste este fotograma, en metros.
        walked(metros) {
            if (!stepsOn || metros <= 0) return;
            desdeElPaso += metros;
            if (desdeElPaso < STEP_EVERY) return;
            desdeElPaso = 0;
            const buf = pisada();
            if (!buf) return;
            // Izquierda y derecha alternan, un poco distintas: dos pisadas
            // idénticas seguidas se oyen como un bucle, no como alguien
            // andando.
            izquierda = !izquierda;
            audio.play(buf, { volume: 0.5, rate: izquierda ? 1.0 : 0.93 });
        },

        // Una se asomó en `donde`, con el oído en `oido`.
        shuffle(donde, oido) {
            if (Math.hypot(donde.x - oido.x, donde.z - oido.z) > SHUFFLE_CARRY) return;
            const buf = roce();
            if (!buf) return;
            audio.play(buf, {
                volume: 0.9, rate: 0.52, position: donde, refDistance: 3, rolloff: 1.2,
            });
        },

        click(donde) {
            const buf = chasquido();
            if (!buf) return;
            audio.play(buf, { volume: 1.3, position: donde, refDistance: 2 });
        },

        // Una voz en bucle por sombra presente, situada donde está ella.
        //
        // La voz NO sigue a la sombra: se sitúa al empezar y se queda. Eso es
        // correcto porque una sombra no se mueve mientras está —se asoma y se
        // mete, pero no camina— y mover un panner cada fotograma por tres
        // voces es trabajo por nada.
        updateChirps(oido, sombras) {
            for (const [sombra, voz] of voces) {
                if (sombra.out) continue;
                // Con desvanecido: cortar un bucle en seco chasquea, y un
                // chasquido justo cuando algo desaparece se lee como un fallo.
                voz.stop(0.25);
                voces.delete(sombra);
            }
            if (!chirpOn) return;
            for (let i = 0; i < sombras.length; i++) {
                const sombra = sombras[i];
                if (!sombra.out || voces.has(sombra)) continue;
                if (Math.hypot(sombra.x - oido.x, sombra.z - oido.z) > CHIRP_CARRY) continue;
                const buf = canto(i);
                if (!buf) continue;
                const voz = audio.play(buf, {
                    volume: chirpVolume,
                    loop: true,
                    // Cada una un poco distinta también en velocidad: tres
                    // cantos exactos se oyen como una sola fuente ancha.
                    rate: 0.92 + i * 0.07,
                    position: { x: sombra.x, y: 1.3, z: sombra.z },
                    refDistance: 3.5,
                    rolloff: 1.3,
                });
                if (voz) voces.set(sombra, voz);
            }
        },

        stopChirps() {
            for (const [, voz] of voces) voz.stop(0.2);
            voces.clear();
        },
    };
}
