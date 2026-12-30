import { CELL, DOOR_WIDTH, cellAt, colEdge, rowEdge, roomIdOf, hasDoor } from "./world.js";

// Cómo se va de una sala a otra en un edificio que no existe.
//
// Caminar hacia el objetivo y resbalar contra lo que choque alcanza para
// rodear una esquina y no para cruzar una puerta: para pasar una puerta casi
// siempre hay que alejarse primero del objetivo, y eso un deslizamiento no lo
// hace nunca. Medido antes de escribir esto: de cuarenta persecuciones con la
// luz encendida noventa segundos seguidos, llegaron cero, y doce no se
// movieron del sitio.
//
// Lo que lo arregla no es geometría sino las mismas dos preguntas con las que
// el edificio se construye a sí mismo. Entre dos celdas vecinas se pasa si son
// la misma sala —y entonces ni siquiera hay pared— o si hay puerta. Las dos
// salen del hash, así que buscar camino no necesita mirar ni una caja, y
// funciona igual en la celda de al lado que a cincuenta kilómetros de acá.

// Cuántas celdas se visitan como mucho antes de rendirse. Es un edificio
// infinito: sin un tope, una celda encerrada manda a buscar para siempre.
export const MAX_VISITED = 900;
// Y hasta dónde se busca. Más lejos que esto no hace falta: no te puede oír
// desde ahí.
export const MAX_CELLS_AWAY = 9;

const key = (c, r) => `${c},${r}`;

// ¿Se pasa de una celda a su vecina? Las dos direcciones dan la misma
// respuesta, que es lo que uno espera de una puerta y lo que hace que un
// camino se pueda recorrer al revés.
export function openBetween(a, b, seed) {
    const dc = b.c - a.c;
    const dr = b.r - a.r;
    if (Math.abs(dc) + Math.abs(dr) !== 1) return false;
    if (roomIdOf(a.c, a.r, seed) === roomIdOf(b.c, b.r, seed)) return true;
    // La pared vive en la línea de la celda de más a la derecha o más abajo, y
    // la puerta se pregunta por esa celda. Preguntando por la otra se obtiene
    // la puerta de la pared de al lado, que es un muro distinto: el camino
    // entonces cruza por donde no hay hueco.
    if (dc !== 0) {
        const c = Math.max(a.c, b.c);
        return hasDoor(c, a.r, 0, seed);
    }
    const r = Math.max(a.r, b.r);
    return hasDoor(a.c, r, 1, seed);
}

// Por dónde se cruza, en coordenadas del mundo: el medio del hueco. Cuando las
// dos celdas son la misma sala no hay pared y el punto sólo es un sitio por el
// que pasar, que está igual de bien.
export function crossing(a, b, seed) {
    if (b.c !== a.c) {
        const c = Math.max(a.c, b.c);
        return {
            x: colEdge(c, seed),
            z: (rowEdge(a.r, seed) + rowEdge(a.r + 1, seed)) / 2,
        };
    }
    const r = Math.max(a.r, b.r);
    return {
        x: (colEdge(a.c, seed) + colEdge(a.c + 1, seed)) / 2,
        z: rowEdge(r, seed),
    };
}

// El centro de una celda.
export function centreOf(c, r, seed) {
    return {
        x: (colEdge(c, seed) + colEdge(c + 1, seed)) / 2,
        z: (rowEdge(r, seed) + rowEdge(r + 1, seed)) / 2,
    };
}

// Anchura por la que se pasa. Una puerta mide DOOR_WIDTH; dentro de una misma
// sala el paso es la celda entera.
export function gapWidth(a, b, seed) {
    return roomIdOf(a.c, a.r, seed) === roomIdOf(b.c, b.r, seed) ? CELL : DOOR_WIDTH;
}

// Camino de celdas de `from` a `to`, ambas incluidas, o null si no lo hay
// dentro del tope. Primero en anchura, que en una retícula sin costes da el
// camino más corto en número de salas — y el número de salas es lo que
// importa, porque cada una cuesta una puerta.
export function findPath(from, to, seed, {
    maxVisited = MAX_VISITED,
    maxAway = MAX_CELLS_AWAY,
} = {}) {
    if (from.c === to.c && from.r === to.r) return [{ c: from.c, r: from.r }];
    if (Math.max(Math.abs(to.c - from.c), Math.abs(to.r - from.r)) > maxAway) return null;

    const start = { c: from.c, r: from.r };
    const vistas = new Map([[key(start.c, start.r), null]]);
    let frontera = [start];
    let visitadas = 0;

    while (frontera.length > 0 && visitadas < maxVisited) {
        const siguiente = [];
        for (const celda of frontera) {
            visitadas++;
            for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const vecina = { c: celda.c + dc, r: celda.r + dr };
                if (Math.max(Math.abs(vecina.c - start.c), Math.abs(vecina.r - start.r)) > maxAway) continue;
                const k = key(vecina.c, vecina.r);
                if (vistas.has(k)) continue;
                if (!openBetween(celda, vecina, seed)) continue;
                vistas.set(k, celda);
                if (vecina.c === to.c && vecina.r === to.r) {
                    // Desandar. Se guarda de quién se vino, no el camino
                    // entero por rama: un camino por celda visitada es, en una
                    // retícula, copiar el mismo prefijo cientos de veces.
                    const camino = [vecina];
                    let paso = celda;
                    while (paso) {
                        camino.push(paso);
                        paso = vistas.get(key(paso.c, paso.r));
                    }
                    return camino.reverse();
                }
                siguiente.push(vecina);
            }
        }
        frontera = siguiente;
    }
    return null;
}

// Lo mismo, pero desde puntos del mundo: la pregunta que de verdad se hace
// quien camina.
export function routeBetween(fromPoint, toPoint, seed, options = {}) {
    return findPath(
        cellAt(fromPoint.x, fromPoint.z, seed),
        cellAt(toPoint.x, toPoint.z, seed),
        seed,
        options,
    );
}
