# Raptor

Un **framework 2D sobre WebGL**, escrito a mano en JavaScript puro (módulos ES).
Usa [gl-matrix](https://glmatrix.net/) para las matrices y nada más. Cada demo se
distribuye además como un `.html` autocontenido que se abre en cualquier
navegador sin servidor ni conexión.

**▶ En vivo:** <https://jukoleda.github.io/raptor-project/>

```js
import { App, Rectangle } from "./raptor.js";

App.boot({ title: "Hola" }, (app) => {
    const caja = app.add(new Rectangle(app.gl, { width: 2, height: 1 })
        .setColor({ red: 0.9, green: 0.4, blue: 0.2 }).init());

    app.onUpdate((dt) => caja.setRotation(caja.rotation + 90 * dt));
});
```

Eso es un programa completo: `App.boot` espera al documento, monta la página,
crea el canvas y el contexto WebGL, engancha teclado y mandos táctiles y arranca
el bucle. Lo de dentro es tu escena.

## Las capas

Raptor está hecho de piezas que se usan juntas o sueltas. De abajo arriba:

| Capa | Qué hace |
|---|---|
| `shapes/` | Geometría que sabe dibujarse a través de una cámara, incluido `Sprite` |
| `render/` | Texturas, hojas de sprites, animación y los programas de shader |
| `camera.js` | La ventana móvil al mundo: pan, zoom, `follow()` y límites de mapa |
| `raptorEngine.js` | Canvas, contexto GL y **un solo** bucle de render |
| `physics/` | Cuerpos, colisión convexa (SAT) y solver de impulsos |
| `input/` | Estado de teclado y mandos en pantalla que **no se contradicen** |
| `ui/` | El armazón DOM: panel, tarjetas, sliders, lecturas, pantalla completa |
| `audio/` | Sonido sintetizado, para que un build siga siendo un único archivo |
| `assets/` | Declarar, cargar y leer imágenes, JSON, sonidos y fuentes |
| `scenes/` | Menú, partida, final: cada pantalla se monta y se desmonta sola |
| `math/` | Aleatoriedad con semilla y ángulos, para que un nivel se pueda reproducir |
| `render3d/` | **3D**: mallas indexadas, geometría, iluminación y cámara con orientación |
| `app.js` | El shell que conecta todo lo anterior |

Encima va un **kit de juego** —`controls/`, `weapons/`, `vehicles/`— del que
salen las demos de tanques. Es código Raptor normal: nada del motor depende de
él, y borrarlo dejaría el framework intacto.

### Por qué existe `App`

Porque sin él cada demo reescribía lo mismo. Antes de extraerlo, `el()` estaba
copiado literalmente en cuatro archivos, `kv()` en tres, la secuencia de arranque
en cuatro y el conjunto de teclas pulsadas en tres. Las demos sumaban 2682 líneas
frente a 2709 del motor, que es la señal de que faltaba una capa. Ahora suman
2344 y ninguna vuelve a escribir ese armazón.

## Instalar y construir

```bash
npm run build     # framework (dist/) + las dieciséis páginas autocontenidas
npm run check     # valida el grafo de módulos sin escribir nada
npm test          # ejecuta las páginas en un navegador de verdad
```

El build produce dos cosas:

- **`dist/raptor.js`** — el framework como librería ESM, con los 107 nombres
  públicos; y **`dist/raptor.global.js`** para un `<script src>` de toda la vida,
  que deja `window.Raptor`.
- **Las páginas** (`engine.html`, `editor.html`, `tanks.html`, `dyno.html`,
  `drive.html`, `sprites.html`, `assets.html`, `bosque.html`) — cada una
  autocontenida: gl-matrix y el framework embebidos.

En una aplicación se importa desde la raíz, o desde una sola capa si solo quieres
una:

```js
import { App, World, Body } from "raptor-engine";
import { collide } from "raptor-engine/physics";
```

## Estructura

```
raptor.js                  # Entrada pública del framework: import { App, ... }
package.json               # Nombre, versión y mapa de exports por capa
dist/
  raptor.js                # GENERADO: el framework como librería ESM
  raptor.global.js         # GENERADO: para <script src>, deja window.Raptor
index.html                 # Portada (escrita a mano): enlaza las demos
engine.html                # GENERADO: demo de formas autocontenido, doble clic
editor.html                # GENERADO: editor visual autocontenido, doble clic
tanks.html                 # GENERADO: demo cañón vs blindaje, doble clic
dyno.html                  # GENERADO: banco de pruebas motor/caja, doble clic
drive.html                 # GENERADO: batalla de tanques (IA + combate), doble clic
sprites.html               # GENERADO: sprites, texturas y animación, doble clic
assets.html                # GENERADO: carga de assets con manifiesto, doble clic
bosque.html                # GENERADO: El Bosque, un juego completo, doble clic
muro.html                  # GENERADO: El Muro, un rompeladrillos, doble clic
salas.html                 # GENERADO: Las Salas, trazado de rayos, doble clic
shapes3d.html              # GENERADO: formas 3D con luz y cámara orbital
editor3d.html              # GENERADO: editor 3D
tanks3d.html               # GENERADO: cañón vs blindaje en 3D
dyno3d.html                # GENERADO: banco de pruebas en 3D
sprites3d.html             # GENERADO: texturas y billboards
assets3d.html              # GENERADO: carga de assets en 3D
drive3d.html               # GENERADO: batalla de tanques en 3D
bosque3d.html              # GENERADO: El Bosque 3D, el juego completo
dev.html                   # Demo en desarrollo (módulos ES + gl-matrix por CDN)
editor-dev.html            # Editor en desarrollo (módulos ES + gl-matrix por CDN)
tanks-dev.html             # Demo de tanques en desarrollo (módulos ES + CDN)
drive-dev.html             # Demo de conducción en desarrollo (módulos ES + CDN)
dyno-dev.html              # Banco de pruebas en desarrollo (módulos ES + CDN)
sprites-dev.html           # Demo de sprites en desarrollo (módulos ES + CDN)
assets-dev.html            # Demo de assets en desarrollo (módulos ES + CDN)
bosque-dev.html            # El Bosque en desarrollo (módulos ES + CDN)
.github/workflows/
  deploy.yml               # Despliega el sitio en GitHub Pages en cada push a main
vendor/
  gl-matrix-min.js         # Copia vendorizada de gl-matrix (para el build offline)
tools/
  build.mjs                # Sigue el grafo de imports: dist/ + páginas; falla si hay nombres duplicados
  test.mjs                 # Suite: ejecuta las páginas generadas en un navegador real
editor/
  editor.js                # Editor visual: UI + edición en vivo de las entidades
weapons/
  tanksDemo.js             # Demo de armas: cañón, blanco con blindaje y HUD
controls/
  driveDemo.js             # Demo de batalla: tanque manejable, enemigos con IA y HUD
vehicles/
  dynoDemo.js              # Banco de pruebas: recta larga, motor y caja con telemetría
sprites/
  spritesDemo.js           # Demo de sprites: hoja procedural, animación y capas
assets/
  assetsDemo.js            # Demo de carga: manifiesto, progreso, caché y fallos
demos3d/                   # Las mismas ocho demos, en tres dimensiones
  shapes3d.js              # Las seis primitivas, con luz y órbita
  editor3d.js              # Editor 3D: añadir, seleccionar, editar, soltar
  tanks3d.js               # Balística 3D (reusa components/weapons/)
  dyno3d.js                # Banco de pruebas con cámara de persecución
  sprites3d.js             # Texturas sobre sólidos y billboards
  assets3d.js              # Carga de assets, y lo cargado en escena
  drive3d.js               # Batalla: la misma simulación 2D vista desde detrás del casco
  bosque3d.js              # El Bosque 3D (reusa game/forest.js)
game/                      # El Bosque: un juego pequeño pero completo
  main.js                  # Arranque: crea el SceneManager y va al menú
  menuScene.js             # Menú principal, dificultad y mejor marca
  forestScene.js           # La partida: mapa, movimiento, bellotas, reloj
  endScene.js              # Resultado: victoria o derrota, y qué hacer ahora
  forest.js                # Generación del mapa y colisión con deslizamiento
  art.js                   # Hoja de sprites y sonidos, generados al arrancar
muro/                      # El Muro: un rompeladrillos
  main.js                  # Arranque: pantalla completa, watchResize, escenas
  menuScene.js             # Menú, con el muro del nivel 1 de fondo
  playScene.js             # La partida: pala, pelota, rebotes y muro
  endScene.js              # Resultado y mejor marca de la sesión
  level.js                 # Las reglas: muros por nivel, puntuación, velocidad
  art.js                   # Los seis sonidos, sintetizados al arrancar
salas/                     # Las Salas: trazado de rayos en primera persona
  main.js                  # Arranque, pasadas de pantalla, acumulación, HUD
  tracer.js                # El path tracer: GLSL de trazado y de tono
  level.js                 # El edificio como cajas: salas, puertas, luces
components/
  index.js                 # Barrel de barrels: toda la superficie pública
  app.js                   # App: arranque, canvas, panel, entrada, ciclo de vida
  raptorEngine.js          # RaptorEngine: canvas + lista de entidades + render loop
  camera.js                # Camera 2D: pan/zoom, follow(target) y límites de mapa
  main.js                  # Hola mundo: las formas básicas en pantalla
  ui/
    dom.js                 # el(), card(), kv(), slider(), select(), button(), hint()
    fullscreen.js          # Pantalla completa con los prefijos de Safari
    loadingScreen.js       # Pantalla de carga: barra de progreso y errores
    index.js               # Re-exporta la interfaz
  input/
    keyboard.js            # Keyboard: teclas mantenidas, acciones y axis()
    touchpad.js            # TouchPad: pedales y taps sobre el canvas
    index.js               # Re-exporta la entrada
  assets/
    assets.js              # Assets: manifiesto, carga con progreso, caché y errores
    index.js               # Re-exporta los assets
  scenes/
    scene.js               # Scene: se monta al entrar y se desmonta al salir
    sceneManager.js        # SceneManager: transiciones y carga por escena
    index.js               # Re-exporta las escenas
  math/
    random.js              # createRandom: LCG con semilla, reproducible
    index.js               # Re-exporta las matemáticas
  render3d/
    mesh.js                # Mesh: geometría indexada, transform, material
    geometry.js            # Constructores: caja, esfera, cilindro, cono, plano, toro, prisma
    camera3d.js            # Camera3D: órbita, lookAt, follow y project()
    shaders3d.js           # Programas: iluminado, texturizado y plano
    index.js               # Re-exporta el 3D
  render/
    projection.js          # FOV, profundidad y matrices compartidas
    texture.js             # Texture: imagen en la GPU (URL, canvas o píxeles)
    spriteSheet.js         # SpriteSheet, Animation y Animator
    shaders.js             # Programas de shader, cacheados por contexto
    index.js               # Re-exporta el render
  shapes/
    shape.js               # Clase base: shaders, buffers, transform y draw()
    sprite.js              # Sprite: quad texturizado con fotogramas y tinte
    rectangle.js           # Rectangle
    square.js              # Square (extiende Rectangle)
    triangle.js            # Triangle
    circle.js              # Circle (extiende RegularPolygon)
    polygon.js             # Polygon (puntos) y RegularPolygon (N lados)
    index.js               # Re-exporta todas las formas
  physics/
    body.js                # Body: tipo (static/dynamic), velocidad, masa, grupos
    collision.js           # Detección convexa (círculo + SAT de polígonos)
    world.js               # World: integra, resuelve colisiones, grupos y bounds
    index.js               # Re-exporta la física
  weapons/
    ballistics.js          # Raycast segmento-arista + modelo de penetración
    projectiles.js         # Tipos de proyectil (AP/APCR/HEAT/HE) + esquema de daño
    bullet.js              # Bullet: proyectil (raycast continuo)
    weapon.js              # Weapon: cadencia, penetración, velocidad de boca
    armor.js               # Armor: blindaje por cara + integridad (HP)
    index.js               # Re-exporta las armas
  controls/
    autoAim.js             # AutoAim: elige objetivo (cercano/vida/fuerza) y apunta
    gearbox.js             # Gearbox: marchas, par motor y cambio automático/manual
    tankController.js      # TankController: movimiento estilo tanque + input de teclado
    tankAI.js              # TankAI: máquina de estados enemiga (patrulla/persigue/ataca/huye)
    index.js               # Re-exporta los controladores
  audio/
    mixer.js               # Mixer: reproduce buffers, volumen maestro, silencio, tope de voces
    engineSound.js         # EngineSound: nota del motor sintetizada con Web Audio
    index.js               # Re-exporta el audio
  vehicles/
    engine.js              # Engine: curva de par y potencia derivada (P = T·ω)
    tank.js                # Tank: casco + torreta móvil; diseños (formas y stats)
    index.js               # Re-exporta los vehículos
```

## Cómo verlo

**Opción rápida (cualquier navegador, sin servidor ni internet):** abre con doble
clic el archivo que quieras — son builds autocontenidos con gl-matrix y todo el
motor embebidos, funcionan incluso offline vía `file://`:

- `index.html` — portada que enlaza las demos.
- `engine.html` — demo con las formas.
- `editor.html` — editor visual (ver abajo).
- `tanks.html` — demo de armas: cañón vs blindaje (ver abajo).
- `dyno.html` — banco de pruebas de motor y caja de cambios (ver abajo).
- `drive.html` — batalla de tanques: conduces y luchas contra IA (ver abajo).
- `sprites.html` — sprites, texturas y animación (ver abajo).
- `assets.html` — carga de assets: manifiesto, progreso y errores (ver abajo).
- `bosque.html` — **El Bosque**: un juego completo con menú (ver abajo).
- `muro.html` — **El Muro**: un rompeladrillos a pantalla completa (ver abajo).
- `salas.html` — **Las Salas**: trazado de rayos en tiempo real (ver abajo).

**Online:** publicado con GitHub Pages en
<https://jukoleda.github.io/raptor-project/>. El workflow
`.github/workflows/deploy.yml` regenera las páginas y despliega en cada push a
`main`.

**Desarrollo (con módulos ES):** `dev.html` / `editor-dev.html` usan los archivos
fuente directamente, lo que exige servirlos por HTTP (los módulos no cargan desde
`file://`). Con cualquier servidor estático:

```bash
python3 -m http.server 8000   # o: npx serve
# luego abre http://localhost:8000/dev.html  (o editor-dev.html)
```

### Regenerar los HTML

`engine.html`, `editor.html`, `tanks.html`, `dyno.html` y `drive.html` son
**archivos generados**; no los edites a mano (`index.html` sí es la portada
escrita a mano). Tras cambiar algo en `components/`, `editor/`, `weapons/`,
`vehicles/` o `controls/`, reconstrúyelos con:

```bash
node tools/build.mjs
```

**El build sigue los `import`, no una lista.** Las páginas generadas son un
`<script>` plano, así que todas las declaraciones caen en un mismo ámbito: dos
módulos que declaren el mismo `const` son un `SyntaxError` que deja la página en
blanco, y dos que declaren la misma `function` se pisan en silencio. Antes cada
página llevaba su lista de módulos escrita a mano, en orden de dependencias, y
ambos fallos ocurrieron más de una vez. Ahora el build lee el grafo de imports,
ordena los módulos solo, y **falla** si dos declaran el mismo nombre:

```
Error: dyno.html: nombres duplicados en el ámbito global del bundle.
  BASE_STYLES (const) — components/ui/dom.js y components/camera.js
```

Añadir un módulo a una demo es, ahora, importarlo.

## Editor visual

`editor.html` es un editor básico de escena: canvas del motor + panel de control.

- **Añadir** formas (rectángulo, cuadrado, triángulo, círculo, hexágono).
- **Escena:** lista de formas; clic para seleccionar.
- **Propiedades:** color, posición, rotación y escala de la forma seleccionada,
  con actualización **en vivo** (el motor redibuja cada frame).
- **Física** por forma: tipo de **cuerpo** (dinámico / estático / sin física),
  **grupo** de colisión y **rebote**.
- **Simulación:** **Play/Pausa**, **Gravedad** y **Reiniciar** (restaura las
  posiciones y velocidades de antes de simular).
- **Eliminar** la forma seleccionada.

La edición en vivo es directa porque el motor lee el transform de cada entidad en
`draw()`; los controles solo mutan la forma seleccionada (`setPosition`,
`setRotation`, `setScale`, `setColor`).

## Física (colisiones)

`components/physics/` añade una capa de colisiones 2D (rigid-body lineal):

- **Tipos de cuerpo:** `static` (no se mueve, masa infinita) y `dynamic` (se
  integra y responde a colisiones).
- **Detección convexa:** círculo-círculo, y **SAT** para polígono-polígono y
  círculo-polígono (todas las formas del motor son convexas).
- **Resolución:** corrección posicional + impulso con restitución (rebote).
- **Grupos de colisión:** `groupIndex` (estilo Box2D: mismo grupo negativo → se
  ignoran; positivo → siempre colisionan) más `category`/`mask` por bits.
- **Límites del mundo** (bounds) opcionales para mantener los cuerpos en pantalla.

```js
import { World, Body, STATIC } from "./physics/index.js";

const world = new World({ gravity: { x: 0, y: -6 }, bounds: { minX: -3.2, maxX: 3.2, minY: -2.4, maxY: 2.4 } });
world.add(new Body(circulo, { restitution: 0.6 }));           // dinámico
world.add(new Body(suelo, { type: STATIC }));                 // estático

game.addUpdater((dt) => world.step(dt));                       // integra en el loop
```

> **Alcance (Fase A):** rigid-body **lineal** (sin rotación por impacto). *Soft
> body* y respuesta angular quedan para una fase posterior — ver el
> [ROADMAP](./ROADMAP.md).

## Armas y balística

`components/weapons/` añade armas y balas con penetración realista por blindaje y
ángulo (estilo arcade de tanques). Pruébalo en `tanks.html`.

- **Balas por raycast:** cada frame se lanza el segmento *posición anterior →
  actual* contra las aristas del blanco. Esto evita el *tunneling* de balas
  rápidas y da el punto de impacto exacto **y la normal de la cara** — lo que el
  modelo de ángulo necesita. (Las balas no son cuerpos físicos que rebotan.)
- **Modelo de penetración:** `blindajeEfectivo = blindajeNominal / cos(θ)`, con θ
  el ángulo entre la bala y la normal de la superficie.
  - **Rebota** si θ ≥ umbral (~70°).
  - **Penetra** si `penetración ≥ blindajeEfectivo`.
  - **No penetra** en caso contrario.
- **Blindaje por cara:** frontal / lateral / trasera, deducido de qué arista
  golpea la bala. Angular el blanco cambia el blindaje efectivo.
- **Tipos de proyectil y esquema de daño** (`projectiles.js`): cada tipo escala la
  penetración y el daño del arma y ajusta el modelo de impacto.

  | Tipo | ×Penetración | ×Daño | Rebote | Notas |
  |------|:---:|:---:|:---:|-------|
  | **AP** — Perforante | 1.0 | 1.0 | 70° | Polivalente; el ángulo importa. |
  | **APCR** — Subcalibre | 1.4 | 0.7 | 68° | Más penetración, menos daño, rebota antes. |
  | **HEAT** — Carga hueca | 1.2 | 1.1 | — | Ignora la inclinación y no rebota. |
  | **HE** — Alto explosivo | 0.35 | 1.8 | — | Poca penetración, mucho daño; sin penetrar astilla (25%). |

  `resolveShot()` resuelve el impacto de principio a fin: aplica el modelo de
  penetración afinado por el tipo y devuelve los **HP causados** (penetración =
  daño completo; bloqueo = esquirlas de HE; rebote = 0).

```js
import { Weapon, Armor, raycastShape, resolveShot, PROJECTILES } from "./weapons/index.js";

const weapon = new Weapon({ penetration: 150, muzzleSpeed: 10, reload: 0.6, damage: 25 });
const armor = Armor.rectangle(tankShape, { front: 120, side: 50, rear: 30, frontEdge: 3 });

// Dispara hacia +x con carga hueca (ignora el ángulo del blindaje).
const bullet = weapon.fire(muzzleX, muzzleY, 1, 0, null, PROJECTILES.HEAT);
// ...cada frame:
bullet.update(dt);
const hit = raycastShape(bullet.prev, bullet.position, tankShape);
if (hit) {
    const face = armor.faceForEdge(hit.edgeIndex);
    const shot = resolveShot({
        type: bullet.type, penetration: bullet.penetration, damage: bullet.damage,
        direction: bullet.direction, normal: hit.normal, armor: face.armor,
    });
    // shot.result -> "penetration" | "ricochet" | "block"
    if (shot.damage > 0) armor.takeDamage(shot.damage);
}
```

## Conducción (controles de tanque)

`components/controls/TankController` mueve cualquier forma como un tanque de
orugas: el acelerador la impulsa hacia adelante/atrás según su orientación y el
volante gira el casco **sobre su eje** (giro neutral). Al soltar el acelerador,
la fricción la frena enseguida. Pruébalo en `drive.html` (W/S o ↑/↓ avanzan,
A/D o ←/→ giran; **en móvil** hay un D-pad táctil en pantalla). El mapa es mayor
que la pantalla y la **cámara sigue al tanque** (ver abajo), con un **minimapa**
del mapa completo; el tanque **choca** con muros y obstáculos (colisión por
expulsión círculo-AABB). Puedes **elegir entre cuatro tanques** (teclas 1-4), la
**torreta apunta con el ratón o el dedo** (Q/E la giran a mano) o con
**auto-apuntado** por modos y **fuego automático** (ver abajo), se conduce con
**caja de cambios**
(automática o manual) y se combate contra **doce enemigos con IA** repartidos por
una arena de **57 × 41** unidades, todos con **barra de vida**.
Sigue la convención del motor: rotación en grados CCW y el eje local
**+Y es «adelante»**.

```js
import { TankController } from "./controls/index.js";

const tank = new TankController(hullShape, {
    maxSpeed: 3, accel: 5, turnSpeed: 140,
    bounds: { minX: -3, maxX: 3, minY: -2.1, maxY: 2.1 }, // opcional
});
tank.bindKeys(window);                       // teclado: WASD + flechas
tank.bindTouch({ forward, back, left, right }); // táctil/ratón: elementos-botón
// (o alimenta tú el estado con tank.setInput({forward, turn}) / tank.hold(dir, on))

// ...cada frame:
tank.update(dt);       // mueve y rota la forma; tank.forward / tank.velocity disponibles
```

## Tanques (casco + torreta móvil)

`components/vehicles/Tank` arma un tanque con formas del motor: un **casco** que
conduce (lo mueve un `TankController`) y una **torreta con cañón** que giran
**independientemente** del casco. Ese es el punto: el arma mantiene la puntería
mientras el casco maniobra. La torreta guarda un ángulo **absoluto** del mundo y
gira a la cadencia (`traverse`) de cada diseño.

`TANK_DESIGNS` trae cuatro diseños que varían la **forma** del casco y la torreta
además de las prestaciones, así que cada uno se conduce distinto:

| Diseño | Casco | Torreta | Vel. máx | Torreta °/s |
|--------|-------|---------|:---:|:---:|
| **Medio** | `Rectangle` | `Circle` | 3.0 | 120 |
| **Ligero** | `Triangle` | `RegularPolygon` (5) | 4.4 | 180 |
| **Pesado** | `RegularPolygon` (6) | `Circle` | 1.9 | 60 |
| **Cazacarros** | `Polygon` (cuña) | `Square` | 3.4 | 45 |

```js
import { Tank, TANK_DESIGNS } from "./vehicles/index.js";

const tank = new Tank(gl, { design: TANK_DESIGNS.heavy, x: 0, y: 0 });
tank.addTo(game);

// El casco se conduce con las stats del diseño:
const driver = new TankController(tank.hull, { ...tank.design.drive });

// ...cada frame:
driver.update(dt);
tank.aimAt(worldPoint, dt);  // o tank.traverse(±1, dt) para girarla a mano
tank.sync();                 // coloca torreta y cañón sobre el casco
// tank.muzzle -> boca del cañón, listo para el módulo de armas
```

## Rey de la colina: dos escuadrones

`drive.html` es una batalla **por equipos** con un objetivo en el centro del mapa.

- **Despliegue enfrentado:** tú y **5 aliados** (azules) al oeste, **5 enemigos**
  (rojos) al este, con la zona entre medias. Tu tanque conserva los colores de su
  diseño para que siempre te encuentres.
- **La zona** (disco translúcido, radio 4,5) cambia de color según quién la pisa:
  neutral, tuya, del enemigo o **en disputa**.
- **Se gana controlándola 30 s.** Un bando solo suma tiempo si está **solo**
  dentro; con los dos bandos presentes el reloj **se para**. Con la zona vacía,
  ambos marcadores decaen poco a poco. Ir en número ayuda, pero con rendimientos
  decrecientes (×1,6 como mucho), así que un tanque suelto también captura.
- **Final:** ganas por control o destruyendo al escuadrón enemigo; pierdes si el
  enemigo la controla 30 s o si te destruyen. El banner dice por qué.
- **Sin fuego amigo:** los proyectiles atraviesan a los tuyos.

### Ver a tu escuadrón

En un mapa de 57 × 41 tus aliados suelen estar fuera de pantalla, así que cada
uno vivo que quede fuera de la vista tiene una **flecha azul fijada al borde**
apuntando hacia él (desaparece en cuanto entra en cuadro). El panel de escuadrón
añade además **a qué distancia** está cada uno, y el minimapa los pinta en azul.

### Colisiones por la forma del vehículo

Los cuerpos ya **no chocan como círculos**: el casco colisiona por su **contorno
real** usando el SAT de `components/physics/`. Un filtro barato por radio
descarta lo que está lejos y solo entonces se resuelve el solapamiento de verdad,
así que sigue siendo barato con 11 tanques y 82 sólidos.

Se nota: el mismo casco **para a distinta distancia según cómo lo presentes** —
el Medio se detiene a 1,348 u de un bloque puesto de morro (su semilargo, 0,400)
y a 1,223 u de costado (su semiancho, 0,275). Y una cuña puede colarse por un
hueco donde un casco rectangular se engancha.

La IA gana un estado para esto: **`ADVANCE`**, en el que va a por el terreno que
le asignaron (`objective`) y lo defiende, en vez de deambular. Cada tanque recibe
un punto ligeramente distinto alrededor del centro, así el escuadrón se despliega
por la zona en lugar de apilarse. Y ya no persigue solo al jugador: apunta al
**rival vivo más cercano de su equipo**, sea quien sea.

## Blindaje y balística en la batalla

`drive.html` **usa el modelo de penetración completo** de
`components/weapons/`, no daño plano: los proyectiles se lanzan por *raycast*
contra el **casco poligonal** de cada tanque, así que importa **qué cara**
golpean y **con qué ángulo**.

- **Blindaje por cara**, deducido de la propia silueta del casco con
  `Armor.forHull(shape, { front, side, rear })`: cada arista se clasifica según
  hacia dónde mira en el espacio local (frontal si está a menos de 75° del
  «adelante» local, trasera si está igual de lejos, lateral el resto). Sale
  gratis para cualquier casco convexo — el rectángulo da 1 frontal / 2 laterales
  / 1 trasera, el triángulo del Ligero **dos caras de nariz**, el hexágono 2/2/2
  y la cuña del Cazacarros 2 frontales / 2 laterales / 1 trasera.
- **Tipos de proyectil** seleccionables (**C**): AP, APCR, HEAT y HE, cada uno
  con su penetración, daño, umbral de rebote y sensibilidad al ángulo.
- **Rebote**: un proyectil que patina sigue volando, más lento y con menos
  penetración — puede acabar impactando en otra cosa.

| Diseño | Frontal | Lateral | Trasera | Cañón |
|--------|:---:|:---:|:---:|:---:|
| **Ligero** | 30 | 18 | 14 | 55 mm |
| **Medio** | 65 | 38 | 28 | 95 mm |
| **Cazacarros** | 85 | 42 | 30 | 125 mm |
| **Pesado** | 105 | 62 | 45 | 145 mm |

Esto le da profundidad táctica real: un Medio (95 mm) **no atraviesa** el frontal
de un Pesado, pero sí su costado — o puede cargar **HEAT** (114 mm, que ignora la
inclinación) para perforarlo de frente. Y la nariz triangular del Ligero
**desvía** proyectiles perforantes que la golpean muy oblicuos.

> El casco de la cuña se reorientó a sentido **antihorario** al integrarlo: el
> raycast deduce la normal saliente asumiendo esa dirección, y con el orden
> anterior todas sus caras habrían rebotado siempre.

## Auto-apuntado

`components/controls/AutoAim` cede la torreta a una política de selección de
objetivo. Un solo botón (**T**, o 🎯 en móvil) recorre las políticas, así que
puedes pasar de «apunta a lo que tengas encima» a «remata al herido» sin soltar
el volante:

```
OFF → Más cercano → Menos vida → Más vida → Más fuerte → OFF …
```

| Modo | A quién apunta |
|------|----------------|
| **Más cercano** | El más próximo — el que probablemente te está disparando. |
| **Menos vida** | El de menos HP restante: para rematarlo. |
| **Más vida** | El de más HP restante: el que más va a durar. |
| **Más fuerte** | El de mayor **amenaza de diseño** (`Tank.power` = resistencia × daño por segundo), esté como esté de dañado. |

Solo elige objetivo y mueve el cañón: **nunca dispara**. Los empates se rompen
por distancia y, en un empate exacto, gana el objetivo actual, para que el cañón
no oscile entre dos candidatos iguales.

```js
import { AutoAim, AIM_MODE } from "./controls/index.js";

const autoAim = new AutoAim(playerTank, { mode: AIM_MODE.OFF });
autoAim.cycle();                       // avanza al siguiente modo

// ...cada frame:
const objetivo = autoAim.update(dt, enemigos.map((e) => e.tank));
// objetivo === null si está desactivado o no queda nadie vivo
autoAim.label;   // "Más cercano" | "Menos vida" | ...
```

En `drive.html` la prioridad es: giro manual (Q/E) **>** auto-apuntado **>**
puntero, y el objetivo enganchado se marca con una **retícula** en el mundo y un
círculo en el minimapa.

### Fuego automático

El botón **AUTO** (tecla **F**) mantiene el gatillo por ti: dispara en cuanto el
cañón ha recargado. Cuando hay un objetivo enganchado no malgasta proyectiles —
**espera a que la torreta esté alineada** (4° de margen) y **no dispara si hay
cobertura por medio**. Sin objetivo se comporta como tener el gatillo apretado.
Se combina con el auto-apuntado: 🎯 elige a quién, AUTO aprieta el gatillo.

`Tank.aimErrorTo(punto)` devuelve los grados que le faltan al cañón para estar
sobre un punto — lo usan tanto el fuego automático como la IA enemiga.

## Banco de pruebas: motor, caja y telemetría

`dyno.html` es una **recta de 420 × 9 m** (unas 47 veces más larga que ancha) para
jugar con un tren motriz. Todo va en **unidades reales** —metros, segundos,
newtons, N·m— así que los números del panel significan algo.

### El motor (`components/vehicles/Engine`)

El par **no es plano**: sube desde el ralentí, hace pico a media vuelta y cae
hacia el corte. Esa forma es la razón de ser de las marchas, así que es lo que
modela la curva:

```
par(rpm) = parMáximo · (1 − k · desviación²)
```

con una `k` distinta por debajo y por encima del pico, elegida para que la curva
pase exactamente por los valores que le des a ralentí y al corte.

La **potencia no se configura: sale** del par y las vueltas —

```
P [W] = T [N·m] · ω [rad/s],   ω = rpm · 2π / 60
```

— y por eso el pico de potencia siempre cae **a más vueltas** que el de par: el
par ya está bajando, pero ω sube más rápido. Con los valores por defecto: par
máximo **340 Nm a 3400 rpm**, potencia máxima **247 CV a 6280 rpm**.

### La caja en modo mecánico

Dale a `Gearbox` relaciones reales y un `Engine` y deja de estimar: las
revoluciones **vuelven** desde la velocidad a través de la transmisión, y
`wheelTorque` / `wheelForce` dicen lo que llega de verdad al suelo.

```js
const engine = new Engine({ peakTorque: 340, peakTorqueRpm: 3400, redlineRpm: 6800 });
const caja = new Gearbox({
    engine, gearRatios: [3.6, 2.1, 1.4, 1.0, 0.8],
    finalDrive: 3.9, wheelRadius: 0.34,
});
caja.update(dt, { speed, throttle });
caja.engineRpm;    // vueltas reales
caja.wheelForce;   // newtons en el suelo
caja.gearTopSpeed; // a cuánto llega esa marcha
```

Sin esos parámetros la caja conserva el modelo normalizado ligero que usa la
batalla, así que nada cambia allí.

### Lo que puedes probar

- **Curva en vivo** de par y potencia, con marcas en los dos picos y una línea
  vertical donde está el motor ahora mismo.
- **Sliders del motor**: par máximo, a qué vueltas y dónde está el corte.
- **Grupo final** ajustable, para ver el compromiso aceleración / velocidad
  punta: con 4.8 el 0-100 baja a 4,87 s; con 2.8 sube a 6,00 s.
- **Cronómetro**: 0-100 km/h, 400 m con velocidad de paso, distancia y G máxima.
- **Caja automática o manual** (G, y Z/X): déjala en 5ª desde parado y verás el
  motor ahogarse — 9 km/h en 2,5 s, frente a 62 km/h en 1ª.

**En móvil** hay controles sobre la pista: **GAS** y **FRENO** (pedales, se
mantienen pulsados), **▲/▼** para cambiar de marcha, **AUTO/MAN** para alternar
el modo y **↺** para volver a la salida. Teclado y táctil alimentan el mismo
estado, así que ninguno pisa al otro.

Con la configuración de fábrica: **0-100 en 4,87 s** y **400 m en 13,35 s** a
169 km/h de paso.

### La capa de audio

`Assets` carga un WAV y lo decodifica en un `AudioBuffer`. Convertir ese buffer
en algo que se oiga eran doce líneas de Web Audio que cada juego escribía por su
cuenta — y dos lo hacían, idénticas, en `game/forestScene.js` y en
`assets/assetsDemo.js`. Ninguna de las dos copias sabía bajar el volumen,
silenciar, parar un sonido ya empezado, ni dejar de crear voces cuando ya había
cien. Eso es lo que hace `Mixer` una capa y no un fragmento:

```js
app.audio.play(app.assets.sound("moneda"));
app.audio.play(buffer, { volume: 0.3, rate: 1.4 });

const ambiente = app.audio.play(bosque, { loop: true });
ambiente.stop(0.5);           // se desvanece en medio segundo

app.audio.setVolume(0.2);
app.audio.setMuted(true);
app.audio.stopAll();          // lo que quiere una escena al desmontarse
```

Todo `App` trae uno en `app.audio`. Construirlo no cuesta nada —no crea ningún
`AudioContext` hasta que algo suena de verdad— y es también **el dueño del
contexto**: antes `Assets` creaba uno para decodificar y `EngineSound` otro para
sintetizar, así que una página podía acabar con dos y un volumen maestro que no
llegaba a ninguno. Ahora los dos reciben el mixer.

Tres cosas que impone el navegador y que la capa absorbe para que quien la use
no tenga que pensarlas:

- Un `AudioContext` creado antes de un gesto del usuario nace suspendido y
  Chrome se queja, así que el contexto se crea **en el primer uso**.
- Sonar necesita un gesto; decodificar no. `play()` reanuda el contexto solo.
- `resume()` es **asíncrono**, y `context.state` pasa a `"running"` antes de que
  el hilo de audio esté produciendo. Una rampa de ganancia programada en esa
  ventana no llega nunca. El mixer marca el momento real en que arrancó y, hasta
  entonces, aplica el volumen de golpe en vez de con rampa: no hay nada audible
  todavía, así que no hay chasquido que evitar. Cuando el `resume` aterriza,
  vuelve a aplicarlo — así un volumen elegido antes del primer clic no se pierde.

Sin Web Audio todo son no-ops y `play` devuelve `null`, de modo que quien llama
nunca tiene que protegerse.

### Sonido del motor

Las páginas son autocontenidas y se abren desde `file://`, así que no hay
ficheros de audio: la nota se **sintetiza** con Web Audio en
`components/audio/EngineSound`. Lo que da el tono es la **frecuencia de
encendido** —cada cuánto explota un cilindro—:

```
f = rpm / 60 · cilindros / (tiempos / 2)
```

Para un cuatro cilindros de cuatro tiempos eso es `rpm/30`: 27 Hz al ralentí y
227 Hz en el corte. Solos son demasiado graves para el altavoz de un móvil, así
que la nota se apila con varios **armónicos** en diente de sierra (×1, ×2, ×3 y
un ×0,5 de fondo) más algo de **ruido filtrado** para el soplido de admisión. Un
**paso bajo que se abre con la carga** es lo que separa un zumbido lejano de algo
a fondo, y un **cambio de marcha corta la nota** igual que corta la transmisión.

Los navegadores no dejan sonar nada sin un gesto del usuario, así que el primer
clic, toque o tecla lo arranca. **🔊 / M** silencia.

### Pantalla completa

**⛶ / F** pone la demo a pantalla completa. En ese modo la pista se lleva todo el
alto y el panel queda al lado con scroll (debajo, en pantallas estrechas). Como
el panel puede quedar fuera de vista, hay un **HUD compacto** pegado a la pista
con lo que de verdad se mira: marcha, velocidad y cuentavueltas.

## Caja de cambios

`components/controls/Gearbox` es lo que convierte «mantener W acelera» en algo
mecánico. Cada marcha alcanza una fracción del tope de velocidad (`ratios`): las
**cortas tiran fuerte pero se quedan sin vueltas**, la larga apenas empuja pero
es la única que llega al máximo. Las **revoluciones** (`rpm`, 0..1) salen de por
dónde vas dentro de la banda de la marcha, y una curva de par hace que el motor
se **ahogue** abajo y pierda fuerza cerca del corte. Cambiar de marcha **corta la
transmisión** durante `shiftTime` — eso es lo que de verdad se nota al conducir.

Dos modos:

- **Automática** — cambia sola según las vueltas, con histéresis entre
  `upshiftAt` y `downshiftAt` para que no vaya *saltando* entre dos marchas, y
  mete la marcha atrás cuando pides retroceder desde parado.
- **Manual** — eliges tú recorriendo `R · N · 1 · 2 · …`. Si la dejas larga a
  pocas vueltas se ahoga; si la estiras, rebotas contra el limitador.

Cada diseño de tanque trae su propia caja: el **Pesado** solo tiene 3 marchas y
cambia lentísimo (0,5 s), mientras que el **Ligero** lleva 5 y cambia en 0,16 s.

```js
import { Gearbox, GEARBOX_MODE, TankController } from "./controls/index.js";

const gearbox = new Gearbox({
    ratios: [0.3, 0.52, 0.75, 1.0],  // fracción del tope por marcha
    reverseRatio: 0.4,
    shiftTime: 0.25,                 // segundos con la transmisión cortada
    mode: GEARBOX_MODE.AUTO,
});
const driver = new TankController(hull, { ...design.drive, gearbox });

// El controlador la alimenta solo; para el HUD:
gearbox.label;   // "R" | "N" | "1" | "2" | ...
gearbox.rpm;     // 0..1 dentro de la marcha actual
gearbox.torque;  // multiplicador de aceleración (0 mientras cambia)
gearbox.toggleMode();            // automática ⇄ manual
gearbox.shiftUp() / shiftDown(); // solo tiene sentido en manual
```

En `drive.html`: **G** alterna automática/manual y **Z**/**X** cambian de marcha
(o los botones del panel, que también valen en móvil).

## Enemigos (máquina de estados finitos)

`components/controls/TankAI` gobierna un tanque enemigo con una **FSM** de cuatro
estados. No toca el motor ni las armas: lee el mundo, escribe acelerador y giro
en un `TankController`, apunta la torreta y levanta `wantsToFire` cuando tiene
tiro — quien posee el tanque decide qué significa disparar.

```
PATROL   deambula entre puntos al azar, cañón al frente
  │ objetivo a la vista (con línea de tiro)
  ▼
CHASE    va a por él, torreta siguiéndolo
  │ entra en rango de tiro          ▲ se le escapa del rango
  ▼                                 │
ATTACK   mantiene la distancia, apunta y dispara al estar alineado
  │ su salud baja del umbral de retirada
  ▼
RETREAT  rompe el contacto sin dejar de apuntarle
```

Detalles que evitan que la FSM «parezca rota»: **línea de tiro** opcional
(`isBlocked`) para no disparar a través del escenario, y un **detector de
atasco** que da marcha atrás y gira si el tanque no progresa contra un muro.

```js
import { TankAI, AI_STATE_LABEL } from "./controls/index.js";

const ai = new TankAI(enemyTank, enemyDriver, {
    bounds: MAPA,              // por dónde puede patrullar
    sightRange: 6.5,           // a esta distancia empieza a perseguir
    attackRange: 4.5,          // dentro de esto se planta y dispara
    retreatAt: 0.3,            // se retira por debajo de este % de vida
    isBlocked: (a, b) => hayObstaculoEntre(a, b),
});

// ...cada frame:
ai.update(dt, playerTank);   // decide estado, conduce y apunta
if (ai.wantsToFire) disparar(enemyTank);
AI_STATE_LABEL[ai.state];    // "Patrulla" | "Persigue" | "Ataca" | "Se retira"
```

### Salud y barra de vida

Cada `Tank` lleva **integridad** (`hp` / `maxHp`, del diseño) y dibuja su propia
**barra de vida** flotando sobre el casco — nunca rota con él, y cambia de verde
a amarillo y rojo según baja. `tank.takeDamage(n)` devuelve si sigue vivo.

## Cámara 2D

El motor tiene una **cámara** (`components/camera.js`) que es una ventana móvil
sobre el mundo: las formas restan el centro de la cámara y multiplican por el
zoom al dibujarse, así mover la cámara hace *paneo* de toda la escena y subir el
zoom la amplía. `RaptorEngine` crea una por defecto en el origen con zoom 1 (un
no-op), por lo que las escenas que no la tocan se ven igual que antes.

`follow(objetivo, dt)` la lleva suavemente hacia un objetivo (frame-rate
independiente) y `bounds` evita que la vista se salga de los bordes del mapa
(clamp del centro). Así, con un mapa mayor que la pantalla, la cámara sigue al
jugador y se frena en los muros — justo lo que hace `drive.html`.

```js
const camera = game.camera;         // la cámara por defecto del motor
camera.smoothing = 6;               // mayor = más rápida en alcanzar
camera.bounds = { minX, maxX, minY, maxY }; // límites del centro (opcional)
camera.centerOn(player.x, player.y);

// ...cada frame, tras mover al jugador:
camera.follow(player.position, dt); // el render loop dibuja todo a través de game.camera

// Pantalla -> mundo (teniendo en cuenta paneo y zoom): apuntar, seleccionar...
const p = camera.screenToWorld(event.clientX, event.clientY, game.canvas);
```

## Uso básico

```js
import { App, Rectangle, Circle } from "./raptor.js";

App.boot({ title: "Dos formas" }, (app) => {
    app.add(
        new Rectangle(app.gl, { width: 1.4, height: 0.9 })
            .setColor({ red: 0.9, green: 0.3, blue: 0.2 })
            .setPosition({ x: -1, y: 0 })
            .init()            // sube la geometría a la GPU (llamar al final)
    );

    app.add(
        new Circle(app.gl, { radius: 0.6 })
            .setColor({ blue: 0.9 })
            .setPosition({ x: 1, y: 0 })
            .init()
    );
});
```

`App.boot` espera al documento, inyecta los estilos, monta `#app` / `#stage` /
`#panel`, crea el canvas y el contexto, y arranca el bucle **después** de que tu
`setup` termine, para que el primer frame no te pille a medio construir.

### Qué te da `App`

```js
app.gl              // el contexto WebGL
app.canvas          // el <canvas>
app.camera          // la cámara (app.camera.follow(objetivo, dt))
app.stage           // el contenedor posicionado: HUD, banners, mandos
app.keyboard        // Keyboard, ya enganchado a window
app.touch           // TouchPad sobre el canvas

app.add(forma)              // registra una entidad dibujable
app.onUpdate((dt) => {})    // un callback por frame, en segundos
app.addPanel(card(...))     // tarjetas en el panel lateral
app.addOverlay(nodo)        // cualquier cosa encima del canvas
app.use(world)              // plugin: si tiene step(dt), entra en el bucle
app.pause() / app.resume()  // el bucle para; el último frame se queda
app.toggleFullscreen()      // con los prefijos que aún pide Safari
app.on("resize" | "fullscreenchange", fn)
```

`app.use(plugin)` es el punto de extensión: si el objeto tiene `install(app)` se
le deja configurarse; si tiene `step(dt)` o `update(dt)`, se engancha al bucle.
Un `World` de física cumple lo segundo, así que `app.use(world)` basta.

### Entrada que no se contradice

`Keyboard` separa las dos cosas que un juego necesita y que se suelen mezclar:

```js
app.keyboard.isDown("w", "ArrowUp")        // ¿está pulsada ahora? (por frame)
app.keyboard.axis("a", "d")                // −1, 0 o +1, listo para la física
app.keyboard.on("r", reset)                // acción: una vez por pulsación
```

La diferencia importa: `on()` **ignora la repetición automática** del teclado, y
al perder el foco de la ventana se sueltan todas las teclas — si no, la que
estuviera pulsada se queda pulsada para siempre, que es el bug clásico de
cambiar de pestaña acelerando.

`TouchPad` escribe en **el mismo conjunto** de teclas pulsadas, así que un dedo y
una tecla nunca pueden decir cosas distintas:

```js
const gas = app.touch.button("gas", "GAS", "gas");
app.touch.pedal(gas, "gas");                    // mantenido, con captura de puntero
app.touch.tap(app.touch.button("fire", "🔥"), disparar);   // una vez, en pointerdown
app.touch.pad("right", [[aim, auto], fire]);    // anclado a una esquina; array = columna
```

Los pedales usan captura de puntero, de modo que deslizar el dedo fuera del botón
lo suelta en vez de dejarlo pegado. Los taps van en `pointerdown`, no en `click`,
porque en táctil `click` llega ~300 ms tarde y en un botón de disparo eso se
siente roto.

## Sprites, texturas y animación

Hasta aquí todas las formas eran de color plano. `Sprite` es un rectángulo que
dibuja **parte de una textura**, que es de lo que están hechos los juegos.

```js
import { App, Sprite, Texture, SpriteSheet, Animator } from "./raptor.js";

const textura = Texture.fromImage(gl, "heroe.png");
const hoja = new SpriteSheet(textura, { frameWidth: 16, frameHeight: 16 });

const heroe = new Sprite(gl, { texture: textura, frame: hoja.frame(0) })
    .setPosition({ x: 0, y: 0 })
    .init();

const anim = new Animator(heroe, {
    quieto: hoja.animation(4, 5, { fps: 2 }),
    andar:  hoja.animation(0, 3, { fps: 10 }),
});

app.onUpdate((dt) => anim.update(dt));
```

### Texture

Una textura es utilizable **desde el primer frame**: nace como un píxel blanco de
1×1 y se cambia sola por la imagen cuando llega. Nada tiene que esperar y nada
revienta mientras tanto. `texture.loaded` es la promesa, para el código que sí
prefiera esperar.

Fuentes: `fromImage(gl, url)`, `fromCanvas(gl, canvas)`, `fromPixels(gl, bytes, w, h)`
y `solid(gl, color)`.

`fromCanvas` es más útil de lo que parece: es como la demo genera su hoja **al
vuelo**, y por eso `sprites.html` sigue siendo un único archivo que se abre desde
`file://` sin nada al lado — el mismo truco que el sonido del motor.

Tres trampas de WebGL resueltas de una vez, porque cuestan una tarde cada una:

- **La Y va al revés.** La primera fila de una imagen es la de *arriba*; la de
  una textura GL es la de *abajo*. Sin `UNPACK_FLIP_Y_WEBGL` todo sale del revés.
- **Lados que no son potencia de dos** no admiten mipmaps ni `REPEAT`: si los
  pides, la textura se dibuja **negra** y sin explicación. Se comprueba el tamaño
  y se eligen los parámetros que sí valen.
- **Cargar lleva tiempo.** De ahí el píxel blanco de arriba.

`setSmooth(false)` (por defecto) usa `NEAREST` y mantiene el pixel art nítido;
`true` usa `LINEAR` y suaviza. En la demo está en un botón para que se vea.

### Fotogramas y atlas

`SpriteSheet` corta la textura en una rejilla —con `margin` y `spacing` si tu
exportador los añade— y `frame(i)` o `frame(columna, fila)` devuelve el
rectángulo **en píxeles**, que es como se mide una hoja de verdad. `Sprite` lo
convierte a coordenadas 0..1 por ti.

`Animation` guarda **tiempo**, no un contador de fotogramas, así que a 8 fps un
ciclo de andar dura lo mismo a 30 Hz que a 144. `Animator` le pone nombres:

```js
anim.play("andar");   // llamarlo cada frame no lo reinicia
```

Eso último importa: reiniciar la animación en cada frame es lo que deja a un
personaje congelado a media zancada, y es el error más fácil de cometer.

### Tinte

El color de un sprite es un **tinte**: el shader multiplica el téxel por él.
Blanco no toca nada, un color tiñe, y un alfa por debajo de 1 desvanece. Así se
pone un personaje en rojo al recibir un golpe sin una segunda imagen.

```js
heroe.setTint({ red: 1, green: 0.35, blue: 0.3 });          // herido
heroe.setTint({ red: 1, green: 1, blue: 1, alpha: 0.45 });  // fantasma
```

### Voltear

```js
heroe.setFlip({ x: true });
```

Voltea la **imagen**, no la transformación: girar el sprite lo pondría boca
abajo. Es lo que quieres cuando un personaje se da la vuelta.

### Capas

`setLayer(n)` decide el orden de dibujo: las capas bajas primero, y dentro de una
capa manda el orden de inserción. El motor reordena solo cuando algo cambia, no
en cada frame.

```js
const LAYER = { SUELO: -20, SOMBRA: -10, OBJETO: 0, ACTOR: 10, COPAS: 20 };
```

En la demo los troncos están por debajo del jugador y las copas por encima
—aunque se añaden al revés—, así que puedes caminar *detrás* de un árbol. Sin
capas, la única forma de poner un fondo detrás sería añadirlo primero y no
cambiar de opinión nunca.

Los sprites **no sustituyen** a las formas de color: la sombra del personaje es
un `Circle` normal en la misma escena. Cada forma dice con qué programa de shader
se dibuja y el motor cambia entre ellos.

### Un detalle que se ve

Los tiles del suelo se dibujan un 4% más grandes que la casilla que ocupan. Dos
quads que comparten un borde caen sobre un límite de sub-píxel tras la división
en perspectiva, y el rasterizador no le da ese píxel a ninguno: aparece una
**costura** oscura recorriendo todo el mapa. Solaparlos un poco es la solución
habitual; la otra es rellenar el borde de cada celda en la hoja.

## Cargar assets

Un juego no puede dibujar una imagen que todavía no ha llegado. Sin un cargador,
o alcanzas un asset que no está, o cada punto del código se llena de `await`. El
patrón que funciona es viejo y aburrido: **declarar, cargar, y solo entonces
empezar**.

```js
App.boot({
    title: "Mi juego",
    assets: (assets) => assets.add({
        texture: { heroe: "heroe.png", tiles: "tiles.png" },
        json:    { nivel: "nivel1.json" },
        sound:   { salto: "salto.wav" },
        font:    { titulo: "pixel.woff2" },
    }),
}, (app) => {
    // Aquí ya está todo cargado: esto es una lectura síncrona, sin await.
    const heroe = new Sprite(app.gl, { texture: app.assets.texture("heroe") }).init();
    const nivel = app.assets.json("nivel");
});
```

`App.boot` levanta la pantalla de carga, lo carga todo con su barra de progreso y
solo después llama a tu `setup`. Si prefieres llevarlo a mano:

```js
const assets = new Assets({ gl });
assets.texture("heroe", "heroe.png");
await assets.load({ onProgress: (p) => barra(p.ratio) });
```

### El mismo nombre declara y lee

Con URL encola; sin URL busca. Mantiene las dos mitades de la vida de un asset
escritas igual:

```js
assets.texture("heroe", "heroe.png");   // declara
assets.texture("heroe");                // lee, ya cargado
```

Tipos: `texture`, `image`, `json`, `text`, `sound` (decodificado a `AudioBuffer`)
y `font` (registrada en `document.fonts`). `put(clave, valor)` mete algo que ya
tienes en la mano —un canvas que dibujaste— para que lo generado y lo cargado se
lean igual.

### Lo que hace bien, que es donde duele

- **Un asset que falla no cuelga el juego.** Cada tipo tiene su ruta de error y
  su tiempo máximo, así que un nombre de archivo mal escrito es un mensaje, no un
  spinner para siempre. Y `fetch` **no rechaza ante un 404** —llega como una
  respuesta perfectamente correcta—, que es como un archivo que falta se
  convierte tres frames más tarde en un `undefined is not an object`.
- **La misma URL se carga una vez.** Dos claves pueden apuntar al mismo archivo y
  se descarga, decodifica y sube a la GPU una sola vez.
- **El progreso es honesto.** Ni un `<img>` ni `decodeAudioData` dan un tamaño
  fiable, así que se cuenta en **assets**, no en bytes, y se dice. Fingir el byte
  count es lo que produce barras que se atascan en el 73%.
- **La concurrencia está limitada** (8 a la vez): lanzar cuatrocientas peticiones
  de golpe es más lento, no más rápido.
- **Leer mal se queja.** Leer antes de cargar, con el tipo equivocado, una clave
  inexistente o una que falló, lanzan con un mensaje que dice qué pasó — en vez
  de devolver `undefined` para que tropieces con él más adelante.

### Cuando algo falla

Por defecto `load()` rechaza nombrando lo que se rompió. Con `tolerant: true`
sigue adelante y los deja en `assets.failed`, para lo que un juego puede
perderse (un sonido decorativo). La pantalla de carga se pone en rojo y **dice
cuál falló y por qué**: una barra parada en el 73% sin explicación es el peor
resultado posible.

### Sonido

`sound()` deja un `AudioBuffer` listo. **Decodificar no necesita un gesto del
usuario; reproducir sí**, así que el buffer ya está esperando cuando alguien pulsa
por primera vez:

```js
const ctx = app.assets.audioContext;
const source = ctx.createBufferSource();
source.buffer = app.assets.sound("salto");
source.connect(ctx.destination);
source.start();
```

### La demo

`assets.html` le da la vuelta al cargador: el manifiesto es una **tabla que ves
llenarse**, con el estado, el tipo y lo que tardó cada asset, más una entrada
apuntando a un archivo que no existe para que la ruta de fallo esté en pantalla
en vez de descrita. Los assets se construyen al arrancar y se sirven como `data:`
URIs —un PNG de verdad por un `<img>`, JSON de verdad por `fetch`, un WAV de
verdad decodificado por Web Audio—, así que el camino asíncrono se ejercita
entero y la página sigue siendo un único archivo. Apuntar el mismo manifiesto a
archivos reales es cambiar las URLs y nada más.

## Escenas

Hasta aquí una página **era** un juego: una función de arranque, un mundo, y
ninguna forma de ir de un menú a una partida y de ahí a un resultado. Una
`Scene` es esa unidad que faltaba — se construye al entrar y se deshace al
salir.

```js
class Menu extends Scene {
    enter() {
        this.overlay(el("h1", { textContent: "El Bosque" }));
        this.onKey("Enter", () => this.go("juego"));
    }
}

const escenas = new SceneManager(app);
escenas.add("menu", new Menu()).add("juego", new Bosque());
escenas.go("menu");
```

### Lo que importa es el deshacer

Todo lo que una escena crea hay que quitarlo al salir —entidades, callbacks por
frame, atajos de teclado, nodos del DOM— y olvidarse de uno solo es una fuga que
notas tres cambios de escena más tarde, cuando la música del menú sigue sonando
encima del jefe final y el bucle viejo sigue moviendo a un jugador que ya no
existe.

Por eso una `Scene` no te deja registrar esas cosas directamente:

```js
this.add(sprite)          // entidad, se quita al salir
this.onUpdate(fn)         // callback por frame, se desengancha al salir
this.onKey("p", pausa)    // atajo, se desata al salir
this.overlay(nodo)        // DOM sobre el canvas, se elimina al salir
this.panel(tarjeta)       // tarjeta del panel lateral, ídem
```

Cada uno apunta lo que hizo, y salir lo revierte. Si te saltas eso y llamas a
`app.onUpdate` directamente, la limpieza es tuya — que es justo el trato que
conviene hacer a propósito y no por descuido.

### Lo que hace el `SceneManager`

- **Carga al entrar.** Una escena declara sus assets en `preload()`, y la
  primera vez que entras se cargan detrás de una pantalla de carga. Así el menú
  aparece al instante y el arte del nivel llega mientras el jugador lo lee, en
  vez de que todo espere a todo.
- **Funde.** Un corte seco entre dos pantallas se lee como un fallo. El fundido
  también tapa los frames en los que la escena vieja ya no está y la nueva
  todavía no.
- **No se pisa consigo mismo.** Dos `go()` a la vez —una tecla y un clic en el
  mismo botón— harían dos desmontajes y dos montajes entrelazados. El segundo
  espera.

## Las Salas: trazado de rayos en tiempo real

`salas.html` es un edificio sin final, a oscuras, que se recorre en primera
persona con una linterna, y **no rasteriza nada**. No hay triángulos, ni búfer de profundidad, ni modelo de
sombreado aproximado: por cada píxel se lanza un rayo desde el ojo, se busca qué
encuentra, y desde ahí se sigue — rebotando, preguntándole a las lámparas si
ven ese punto, y rebotando otra vez. La luz de la imagen es luz que de verdad
recorrió un camino desde una lámpara hasta la cámara. De ahí el nombre: *path
tracer*.

Mové con **WASD**, mirá con el ratón (hacé clic para capturarlo, **Esc** lo
suelta), **Tab** abre los ajustes y **F** va a pantalla completa. En el teléfono
hay **dos sticks**: el izquierdo camina, el derecho mira. Cuatro botones de
flecha pueden decir «adelante» pero no «adelante y un poco a la izquierda», y no
pueden decir a qué velocidad — por eso `TouchPad` ganó un stick analógico.

### El edificio no se acaba

No hay plano. Hay una **función** del lugar a lo que hay ahí, y da la misma
respuesta siempre. Caminá al este una hora y las salas siguen llegando; volvé y
son las salas que dejaste, hasta el color de las paredes y qué puerta estaba
abierta. Nada se guarda: se deduce, y deducirlo otra vez da lo mismo.

Eso sale de una sola regla: **nada se decide mirando al vecino**. Dónde está
esta pared, qué altura tiene esta sala, si esta puerta está abierta, de qué
color es — todo se responde con un hash de las coordenadas a las que pertenece.
Sin acumular, sin crecer desde un punto de partida, sin estado. Dos trozos
generados con una hora de diferencia encajan en su costura porque ninguno de los
dos consultó nunca al otro.

El trazador no puede tener un edificio infinito: la escena viaja a la GPU como
una textura de tamaño fijo. Lo que tiene es una **ventana** de 7×7 celdas —unos
45 metros de lado, 230 a 300 cajas— alrededor del jugador, que se reconstruye
cuando cruza a otra celda. La ventana es lo que se ve; la función es lo que
existe. Reconstruirla cuesta entre **0,4 y 1,7 ms**, así que cruzar una celda no
se nota.

Tres cosas hubo que diseñar alrededor de eso:

- **La retícula es global.** La línea `i` está en `i × CELL + jitter(i)`,
  evaluable en tiempo constante para cualquier `i`, así que una pared está en el
  mismo sitio se genere en la ventana que se genere. Una suma acumulada habría
  necesitado un punto de partida, y un mundo infinito no tiene ninguno.
- **Las salas se deciden dentro de un bloque de 2×2.** Un hash por bloque elige
  cómo se reparten sus cuatro celdas —cuatro salas pequeñas, dos dominós, o una
  grande—, así que una sala fusionada nunca cruza un bloque y nunca tiene que
  preguntarle a una celda de fuera si son la misma sala. Esa es la pregunta que
  no se puede contestar en un mundo infinito sin guardar estado.
- **Las puertas se deciden por pared**, hasheando la pared. Las dos celdas
  coinciden porque las dos preguntan por lo mismo.

Un 62 % de las paredes entre salas tienen puerta, que está cómodamente por
encima del umbral de percolación de una retícula cuadrada: medido con una
inundación sobre 37×37 celdas, **se llega al 97-99 %** de ellas desde el origen.
Y las salas más grandes reciben lámpara mientras el resto se quedan a oscuras,
iluminadas por lo que entra por sus vanos: un edificio donde todo está igual de
iluminado no tiene profundidad, y una sala oscura vista desde una luminosa es la
mitad de la razón para trazar esto.

### Dos programas, porque la luz directa no tiene una respuesta

De cada fotograma, los rayos de sombra eran cuatro quintas partes del tiempo:
medido, con 7 lámparas 335 ms y con 1 sola 103 ms. Pero las lámparas no se
pueden tirar sin más, porque entonces es otra imagen.

Lo que sí se puede es **muestrear una sola, elegida en proporción a lo que
puede aportar**, y dividir por esa probabilidad. Eso converge exactamente a lo
mismo que probarlas todas —verificado: el brillo coincide al 0,2 %— con un rayo
en vez de tres y pico. Elegir una **al azar** es la versión obvia y es la mala:
se probó, y una lámpara dos salas más allá salía elegida tan a menudo como la
que tenés encima.

Lo interesante es que, medido a igual tiempo de reloj, **una muestra y todas
empatan**: una compra el doble de fotogramas y paga 1,4 veces el ruido en cada
uno. No hay una respuesta mejor; hay dos situaciones distintas. Moviéndote, el
acumulado se tira igual, así que mandan los fotogramas y el ruido dura uno.
Quieto, nadie espera fotogramas y el ruido es lo único que se ve.

Así que hay **dos programas**, uno con 1 muestra y otro con 4, y se dibuja con
el que corresponda:

| | antes | ahora |
|---|---|---|
| moviéndote | 8,7 fps | **16,8 fps** |
| quieto, ruido a igual tiempo | 0,0193 | **0,0181** |

Dos programas y no un bucle acotado por un uniform, que es lo que se intentó
primero: **no se salta el trabajo**. Pedir una muestra dentro de un bucle
escrito para cuatro costaba exactamente lo que costaban cuatro, porque el
rasterizador ejecuta las cuatro iteraciones y enmascara las que no quiere — le
sale más barato que ramificar por píxel. Con el tope metido en el código, el
compilador ve que hay una y borra el resto.

### Una linterna en un edificio apagado

Las lámparas del techo están ahí —el plano dice qué salas tienen una— pero no
se construyen. La única luz la llevás vos: un cono que va con la cámara.

Eso le viene bien al trazador por dos motivos. Uno práctico: una fuente puntual
no tiene nada que sortear, así que la luz **directa** sale con un rayo y casi
sin ruido, al revés que un panel de techo. Y uno que es el punto entero de
trazar rayos: con el edificio apagado, **todo lo que ves fuera del haz es luz
que rebotó**. Apuntá a una pared roja y la sala se tiñe de rojo. Eso no es un
efecto añadido, es lo que queda cuando sacás la luz directa.

La lámpara no está exactamente en el ojo sino un poco por debajo y al costado.
Justo en el ojo no se ve ni una sombra —cada una queda escondida detrás de lo
que la proyecta— y el edificio sale plano.

Y la caída es cuadrática, pero no por debajo de metro y medio. Una linterna de
verdad tiene reflector y una bombilla con tamaño, así que no sigue poniéndose
más brillante cuanto más la acercás; una fuente puntual ideal sí, y arrimarse a
una pared quemaba el haz entero a blanco.

En los ajustes (**Tab**) se pueden encender las lámparas del techo, que es el
modo con el que esto empezó. Y hay un tope de **muestras**: sin tope, quedarse
quieto converge para siempre; en 1, cada fotograma es una muestra nueva y se ve
lo que de verdad sale de una sola. Medido, el ruido cae como 1/√n — 0,0119 con
una muestra, 0,0062 con cuatro, 0,0031 sin tope.

### Qué dibuja esto de verdad, y a qué velocidad

Dos cosas que parecían de rendimiento y eran de medición.

**La primera: el contador de fotogramas no podía bajar de 20.** El motor acota
`dt` a 0,05 s para que un parón largo no atraviese paredes, lo cual está bien
para la física y es veneno para un cuentarrevoluciones. El contador sumaba ese
`dt` acotado, así que diez fotogramas de medio segundo cada uno sumaban 0,5 y
se informaban como 20 por segundo. Durante un buen rato estuve midiendo el tope
de la fórmula creyendo que medía la máquina. Ahora mide por reloj de pared, y
aquí debajo —sobre un rasterizador por software— lo que sale son 7, no 20.

**La segunda: lo que costaba un fotograma dependía de la densidad de la
pantalla.** La resolución de trazado era un porcentaje del búfer del lienzo, y
ese búfer ya viene multiplicado por el `devicePixelRatio`:

| ventana | búfer | trazado al 50 % | píxeles |
|---|---|---|---|
| 700×480, densidad 1 | 700×480 | 350×240 | 84 mil |
| 1600×900, densidad 2 | 3200×1800 | 1600×900 | **1,44 millones** |

Diecisiete veces más trabajo con el mismo número en la interfaz. Ahora se pide
una **altura en píxeles de verdad**, así que la misma ventana cuesta lo mismo
en cualquier pantalla. Comprobado: 1280×900 a densidad 1 y a densidad 3 trazan
las dos 512×360.

Y como no hay forma de saber desde aquí qué GPU hay debajo, el valor por
defecto es **automático**: mide los fotogramas y mueve la resolución, con una
banda muerta ancha entre subir y bajar. Tiene que ser ancha: bajar la
resolución sube los fotogramas, así que un umbral único se dispara a sí mismo y
la imagen oscila entre dos valores para siempre, que se ve peor que quedarse en
el malo.

El panel dice además **qué está dibujando**. Un navegador que no puede usar la
GPU —aceleración desactivada, tarjeta en lista negra, controlador que falta— no
falla ni avisa: cae a un rasterizador por software y sigue, dos o tres órdenes
de magnitud más despacio. Para algo que dibuja sprites da igual; para un
trazador de rayos es la diferencia entre jugar y mirar diapositivas, y es lo
primero que hay que saber cuando esto va lento.

### Un fogonazo y una bengala

La linterna ya no está siempre dada: **dura lo que la tengas apretada**. Clic
izquierdo, o la barra espaciadora, o el botón LUZ en el teléfono. Soltás y
vuelve la oscuridad, y lo que la sala tenía encima se lo lleva con ella.

Eso le viene bien al trazador, por una razón que no es de diseño sino de cómo
converge esto. Quieto y apretando, la imagen se promedia fotograma tras
fotograma: aguantar el botón **es** una exposición larga, y la sala se revela
sola mientras no te muevas. Es la única interfaz que he encontrado donde lo que
el usuario hace con el dedo y lo que el algoritmo necesita para converger son
literalmente el mismo gesto.

Y la otra mitad: clic derecho, o `E`, o el botón BENGALA, dispara un rayo y
donde choca se queda clavada una brasa que sigue alumbrando aunque te vayas.
Podés sembrar el camino y mirar atrás.

El rayo se traza en JS y no en el shader a propósito: lo que el shader sabe es
de qué color sale un píxel, y *dónde cayó un disparo* no es una pregunta sobre
un píxel. Es el mismo test de rebanadas, en la CPU, sobre las mismas cajas.

Una bengala es lo único de este edificio que **no sale del hash**. Todo lo demás
se deduce de dónde estás; una bengala se deduce de lo que hiciste. Por eso vive
en una lista aparte y se vuelve a meter en cada ventana que se arma, en vez de
nacer de las coordenadas como las paredes. Fuera de la ventana no se construye
—ni se vería ni podría alumbrarte— pero no se pierde: volvé y sigue encendida,
en las mismas coordenadas bit a bit.

El tope es de diez, y no es estético: cada bengala es una caja y una luz, y las
dos cosas tienen un sitio contado en el shader.

### La ráfaga

Clic central, `Q`, o el botón RÁFAGA: ocho chispas salen del ojo en un cono,
viajan, rebotan en lo que encuentran y se van apagando. Cada una es una luz de
verdad, así que lo que se ve no es el dibujo de un rayo sino la pared iluminada
por él mientras pasa, y una chispa que se cuela por una puerta alumbra la sala
de al lado — que no sabe nada de chispas.

Van como **luces y no como geometría**, y eso es la decisión entera. Una luz
son tres uniformes que se escriben cada fotograma y no cuestan nada; meterlas
en la escena obligaría a rehacer la textura, la rejilla y el empaquetado en
cada fotograma, que en un teléfono son 4,5 ms — un cuarto del presupuesto a 60
por segundo — para mover ocho cajitas. Verse se ven igual, porque el halo se
dibuja aparte.

Tres cosas salieron de mirarlo, y las tres eran de verdad.

**Una chispa alumbraba sólo hacia abajo.** El muestreo de luces de esta demo
está escrito para paneles de techo: muestrea la cara de abajo y lleva el coseno
del eje Y metido a mano. Una fuente puntual que hereda esa regla deja media
sala a oscuras con una luz flotando en medio, y eso no se lee como un fallo
sino como una decisión artística, que es lo que lo hace difícil de ver.

**El quitarruidos se comía las chispas.** El halo se sumaba dentro del
trazador, antes de filtrar. El filtro se guía por normales y profundidad: ante
una pared lisa todos esos píxeles son el mismo píxel para él, así que repartía
el núcleo por la pared entera y lo que quedaba era una mancha. Repartir no es
un fallo suyo, es su trabajo — el halo no es ruido, es una fórmula cerrada, y
lo que no tiene ruido no tiene por qué pasar por el quitarruidos. Ahora se
dibuja después, en el pase de presentación, recortado por la profundidad que ya
guarda la guía del filtro para que una chispa detrás de una pared no se vea a
través de ella. La diferencia, medida sobre la imagen final: de una pantalla
lavada a un 0,36 % de píxeles por encima de 200 sobre un fondo de 32.

**Y lo que la chispa alumbra está atado a su potencia, pero lo que la chispa
*se ve* no.** Son dos preguntas distintas —una es física, la otra es cuánto
ocupa en la imagen algo que, siendo un punto, no ocuparía nada— y con un solo
número subir una quemaba la otra.

Lo que cuesta tenía una sorpresa. La primera medición decía que una ráfaga se
llevaba el 79 % del fotograma, y era verdad y no significaba nada: el edificio
a oscuras no tiene **ninguna** luz de área —sólo la linterna, que va por otro
camino— así que la ráfaga no multiplicaba ese trabajo, lo estrenaba. Contra la
comparación justa, una sala con las lámparas encendidas, la ráfaga cuesta
1,48 fotogramas por segundo contra 1,57: lo mismo.

Pero buscando esa cifra apareció un cuello de botella de verdad, y viejo. El
rayo de sombra estaba **dentro** del bucle que elige lámpara, con un comentario
mío que decía que así hay uno por muestra y no uno por lámpara. En una lane
suelta es cierto. En una GPU, los píxeles de un mismo grupo eligen luces
distintas, así que el cuerpo del bucle se ejecuta en todos los índices que
alguno de ellos pidió: con dos luces no se nota y con ocho el fotograma se cae
por un precipicio. Sacarlo fuera —elegir dentro, trazar una vez después— llevó
la ráfaga de 0,80 a 1,50, y también abarató las salas con lámparas.

Y un número que decidí midiendo en vez de a ojo: bajar de ocho chispas a dos
sólo compra un 22 % (1,46 contra 1,78). El coste está en que haya muestreo de
luces, no en cuántas haya. Se quedan las ocho.

Lo demás es ritmo: el cono abre 22°, cada chispa sale un poco más rápida o más
lenta que la de al lado, y la imagen promedia sobre siete fotogramas. Sin la
variación de velocidad las ocho van en formación y lo que se ve es una fila
india subiendo por una pared; los siete fotogramas son a la vez menos ruido y
la estela.

### De qué lado viene

El modo de terror no se podía jugar, y no era por la figura. Los pasos decían
**cuánto** faltaba y no **de dónde**: oírla cerca sin saber para qué lado correr
no es tensión, es una moneda al aire. Yo había escrito en ese mismo archivo que
decir dónde está «sería quitar el juego». Al revés — la dirección es lo único
que lo hace existir.

El agujero no estaba en la demo sino en la capa: el `Mixer` aceptaba `volume`,
`rate`, `loop` y `delay`, y nada de sitio. Ahora `listener()` pone los oídos en
el mundo y `play()` acepta `position`. La distancia la hace un modelo inverso
—física— en lugar de la curva de volumen que yo había escrito a mano; lo que
sigue siendo diseño, y por eso sigue escrito en la demo, es el **ritmo**: de
lejos un paso cada 1,25 s, encima tuyo uno cada 0,45.

#### Lo que había que comprobar no era «¿panoramiza?»

Web Audio no acepta un vector «derecha»: lo deduce como `forward × up`. El
jugador tiene el suyo escrito a mano, con sus signos elegidos. Si los dos no
coinciden, el juego entero suena con la izquierda y la derecha cambiadas — y
sobre el papel yo había dado por bueno el razonamiento en los dos sentidos.

Se mide con un `OfflineAudioContext`: el `Mixer` acepta un contexto en el
constructor, así que se renderiza a un búfer y se cuenta la energía de cada
canal. **A la derecha del jugador el canal derecho lleva 3,66 veces la energía
del izquierdo; a su izquierda, 0,27; justo delante, 1,00 exacto; y lo de
delante se pasa a la derecha con sólo girar la cabeza noventa grados.** Cifras,
no oído.

#### Y por eso ahora se puede perder

Antes, al rendirse, se quedaba clavada. Quedarse quieta es silencio, y el
silencio no se distingue de «sigue ahí sin moverse»: nadie descubría nunca que
quedándose a oscuras la suelta. Ahora se va, y con el sonido situado **se la oye
alejarse**. Es la regla entera explicada sin una línea de texto.

### El borrón no era desenfoque

«No me gusta que se vea borroso cuando hay sólo bengalas.» Medido: con una
bengala vieja, la aspereza entre píxeles vecinos era **0,018 contra un brillo
medio de 0,011**. La imagen tenía más ruido que dibujo, y el filtro lo tapaba a
manotazos — lo que se ve como borrón es eso, no un desenfoque.

La causa no estaba en el filtro. Una bengala es un **emisor de área**, y su
tamaño decide dos cosas a la vez: cuánto alumbra y cuánto ruido mete. A diez
centímetros, la estimación de luz directa es casi un rayo apuntando a un punto,
y una estimación así tiene una varianza enorme. A veintiséis centímetros la
misma cuenta tiene mucha menos, y además llega ocho veces más luz.

Resultado, sin cambiar una línea del filtro: **el ruido pasa de 1,58 veces el
brillo a 0,17**. Las dos quejas —poca luz y borrón— eran la misma constante.

Y una trampa en mi propia medición: promediaba el brillo sobre toda la pantalla
y la aspereza sólo sobre los píxeles iluminados. Con un encuadre lleno de negro
eso hunde el cociente, y lo que se mide es hacia dónde miraba la cámara. Ahora
las dos cifras salen de los mismos píxeles.

### Media pantalla, y el stick donde pongas el dedo

Un disco clavado en una esquina obliga a encontrarlo antes de moverte, y en un
juego a oscuras eso significa mirarte el pulgar en vez de mirar la sala. Cada
mitad de la pantalla es ahora su propio stick: tocás donde quieras y el centro
queda ahí. La izquierda camina, la derecha mira.

**Dos toques y arrastrás: corrés.** En un teléfono no hay ninguna tecla que
apretar a la vez, así que el aviso tiene que ser el gesto. Un toque corto y
quieto cuenta como el primero de un doble; uno que arrastró, no — arrastrar ya
es moverse.

Los botones siguen por encima de las zonas, y hay una prueba que lo afirma con
`elementFromPoint`: un pulgar que apunta a BENGALA no quiere además girar la
cámara. Esa prueba importa más de lo que parece, porque las otras despachan los
eventos directamente sobre la zona y **pasarían igual si un dedo de verdad no
la alcanzara nunca** — que es exactamente lo que descubrí cuando el arrastre
con puntero real falló.

### Por qué «nunca apareció» tres veces

La primera vez era navegación: no sabía cruzar una puerta. La segunda vez
—arreglada la navegación— seguía sin aparecer, y la causa era otra:

- **Iba a 1,55 m/s contra tus 2,6.** Si estabas explorando, nunca te alcanzaba.
- **Nacía a 19-28 metros**, que en un edificio a oscuras es fuera del alcance
  del haz, fuera del alcance del sonido de los pasos y a medio minuto de
  camino. Lo que se veía desde adentro era nada.
- **No brillaba.** Una figura que sólo refleja luz, a veinte metros donde el
  haz ya no llega, es una figura que nadie ve venir.

Y debajo de eso, un bug que hacía invisible el problema: **«se movió» no
significaba haberse movido**. Apuntando justo a un eje el paso del otro es
cero, y preguntar si cabe en `pos.z + 0` es preguntar por donde ya está, que
está libre — así que sumaba cero y se daba por movida. Quedaba congelada contra
una pared diciendo que caminaba: no acumulaba paciencia, no replanificaba
nunca. Mi propia instrumentación decía «nunca trabada» porque le preguntaba lo
mismo que estaba mal.

Lo que faltaba de verdad era **una prueba del modo entero en la página**. Todo
lo de la figura estaba probado con el módulo suelto, y cada pieza pasaba. El
conjunto no llegaba. Ahora hay una que afirma lo único que le importa a quien
juega: si te quedás quieto alumbrando, te alcanza — y dice en cuántos segundos.

### Gente sombra

Lo que había aquí era un perseguidor: te oía, venía y te alcanzaba. Funcionaba,
y jugarlo dejó claro que el miedo no estaba ahí. Lo que asusta de un pasillo a
oscuras no es que algo corra hacia vos. Es la sensación de que algo se quedó
mirándote desde el marco de la puerta, y de que ya no está cuando volvés a
mirar.

Así que éstas no persiguen y **nunca te tocan**. No hay forma de perder. La
tensión no es el riesgo: es que no se puede comprobar nada.

Tres reglas, y ninguna necesita trazar casi nada:

1. **Sólo salen donde el edificio tiene un borde del que asomarse.** Los apunta
   `buildWindow` mientras construye la geometría —46 marcos de puerta y 56
   esquinas de bloque en una ventana— así que no hay forma de que aparezca una
   de pie en mitad del salón. Y como salen de la geometría, no hace falta
   comprobar nada en tiempo de ejecución.
2. **Se van en cuanto las mirás** — no en cuanto las alumbrás. Son dos cosas
   distintas y de las dos la que da miedo es la primera: la barra de los ojos
   emite, así que se la ve a oscuras, y lo que la echa es que te des la vuelta
   hacia ella. **0,21 segundos** desde que entra en el centro de tu vista hasta
   que no está, lo justo para no llegar a enfocarla.

   Y **de reojo aguantan**. El cono es de 26° a cada lado del centro de la
   pantalla, no el campo de visión entero: con el campo entero no se las vería
   nunca, porque se irían antes de entrar en cuadro. Esa diferencia es el
   juego. Medido: a 30° y a 45° aguantan indefinidamente.
3. **Si te acercás, se van antes de que llegues**, sin aviso y aunque no lleves
   la luz encendida.

Y hubo una cuarta que no estaba y hacía falta: **se van solas al rato**. Sin
eso salían una vez y se quedaban ahí para siempre, porque lo único que las
echaba era la luz o acercarte. Medido: **tres apariciones en dos minutos
enteros**. Una sombra que no se va deja de ser una sombra y pasa a ser un
mueble. Con un plazo de 7 a 17 segundos son **23 apariciones** en los mismos dos
minutos, entre 7,5 y 16 m, y girando despacio tenés una en el campo de visión
**la mitad del tiempo**.

#### Asomarse e irse son el mismo gesto

Un trazador de caminos no tiene transparencia: no hay forma de desvanecer una
figura. Pero tampoco hace falta. El cuerpo vive **detrás** del borde y sale 58
cm hacia adelante al asomarse, así que irse es meterse otra vez — y lo que la
oculta es la misma pared de la que salió, que es exactamente lo que haría
alguien escondido en un marco.

La inclinación va por el mismo camino. Una caja alineada a los ejes no puede
girar, así que son **tres cajas escalonadas**: los pies atrás, el torso 24 cm
por delante, y la barra de los ojos un poco más. A la escala de una figura
entrevista medio segundo a doce metros, ese escalón se lee como alguien
inclinado.

El cuerpo es casi negro pero **no negro del todo**: una caja de albedo cero no
devuelve un solo fotón y se lee como un agujero recortado en la pared, no como
una persona. Lo único que emite es la barra de los ojos, y no está en la lista
de luces — se ve a oscuras, pero no ilumina nada.

Meterse va **cuatro veces más rápido que salir** (0,13 s contra 0,42). Al mismo
ritmo, desde que la mirás hasta que no está pasaba medio segundo igual, que es
exactamente lo que había que quitar.

#### Y cantan

Una langosta no hace un tono: hace un **tren de pulsos**. Frota una pata contra
el ala y cada diente del raspador da un golpe seco; lo que oís como «zumbido»
son unos setenta de esos golpes por segundo. El timbre sale del ritmo, no de la
forma de onda — por eso un seno con vibrato suena a sintetizador y esto suena a
bicho.

Cada sombra lleva su velocidad de pulso y su tono, porque tres cantos iguales
se oyen como una sola fuente ancha y tres distintos se oyen como tres cosas. Y
va en ráfagas: un zumbido continuo se vuelve ruido de fondo en diez segundos y
deja de significar nada.

#### La trampa que costó 27× de calidad

La imagen no acumulaba con una presencia delante. Ocho segundos quieto daban
**siete muestras**, y el juego entero se veía a través del ruido.

Es geometría que se mueve, así que hay que tirar lo acumulado — pero yo lo
tiraba cuando *había* una, no cuando se *movía*. Una asomada del todo y quieta
es geometría estática. Distinguir las dos cosas: **7 muestras → 190**.

### La ruleta rusa

Todos los caminos vivían los mismos rebotes, y eso reparte el trabajo al revés
de como aporta: un rayo que ya perdió el 90 % de lo que traía en tres paredes
oscuras cuesta un rebote entero igual que el primero y suma casi nada.

La ruleta los mata al azar con probabilidad 1−q y multiplica por 1/q a los que
sobreviven. No es una aproximación ni un ajuste de calidad: la esperanza no
cambia, porque q·(x/q) + (1−q)·0 = x. La imagen a la que converge es
exactamente la misma, y eso está comprobado en vez de declarado — 0,5493 sin
ruleta contra 0,5498 con ella, un 0,08 %.

Dos detalles sin los cuales hace más mal que bien. Los primeros rebotes no
entran, porque son los que más pesan y los que menos ruido toleran. Y q va
acotado por abajo: con q libre, un camino casi muerto que sobrevive se
multiplica por un número enorme y deja una mota blanca que no se va con
ninguna cantidad de muestras.

El rebote desde el que entra lo decidí midiendo. Entrando en el 1 va un 41 %
más rápido pero la imagen queda un 10 % más ruidosa a igualdad de tiempo, que
ya no es gratis sino cambiar calidad por velocidad. Entrando en el 2 son 20 %
más de fotogramas con el mismo ruido a los mismos segundos.

### Los espejos, y por qué estaban negros

Apuntar la linterna a un espejo dejaba la sala entera a oscuras. No era
exactamente un fallo: era una respuesta honesta a una pregunta que nadie quiere
que le hagan. **Un espejo perfecto no dispersa nada**, así que con el haz encima
de uno no hay ni una superficie con luz directa en toda la sala. Y la luz que
*debería* haber llega por linterna → espejo → pared, que es un camino con un
espejo en medio: el muestreo directo no puede recorrerlo, porque la reflexión es
una sola dirección y la probabilidad de que un rebote al azar caiga sobre una
fuente puntual es cero.

El arreglo es **reflejar la linterna junto con el rayo**. Eso es lo que un
espejo le hace a una lámpara: pone una segunda lámpara detrás del cristal, y lo
que ves *en* el espejo lo ilumina esa. La distancia sale gratis: lo lejos que
está la linterna virtual es lo que viajó la luz de verdad, ojo → cristal →
pared.

Y hay un detalle que lo hace exacto en vez de aproximado: mientras no haya
pasado nada que no sea un espejo, **la línea de vuelta hasta la linterna es el
camino por el que vino este rayo**, trazado un momento antes y sin nada en
medio. No hace falta volver a trazarlo — y trazarlo daría la respuesta
equivocada, porque se chocaría con el mismísimo espejo que tiene que atravesar.

Encima, un 5 % de lo que llega a un espejo se dispersa en vez de reflejarse. Sin
eso el haz cruza el cristal sin dejar marca, y un espejo sin marca se lee menos
como espejo que como agujero.

Medido de frente a un espejo, con el brillo medio de la pantalla:

| | antes | ahora |
|---|---|---|
| con linterna | 0,0000055 | **0,0787** |

### El denoiser, que es lo que hace viable todo esto

El problema de un trazador de caminos no es que su respuesta esté mal: es que
**una** muestra de esa respuesta es ruidosísima, y promediar las suficientes
para que no se note lleva segundos. Un *denoiser* ataca por el otro lado: hace
que cuatro muestras **parezcan** sesenta, gastando unas lecturas de textura en
vez de unos cientos de pruebas rayo-caja.

Es un desenfoque, que es justo lo que no se le puede hacer a una imagen
renderizada. Lo que lo salva es que está **guiado**: el peso de cada vecino se
multiplica por cuánto se parece al píxel del centro en cosas que no tienen nada
que ver con el ruido — la **normal**, así nunca arrastra la luz de una pared
por encima de una esquina a otra que mira a otro lado; la **profundidad**, así
nunca trae la sala del fondo a través de un vano sobre la pared de al lado; y
el **color**, flojito, para que un borde de sombra duro sobreviva.

La normal y la profundidad salen de un búfer que el trazador llena con un solo
rayo primario — y que, con la cámara quieta, no cambia y **no se vuelve a
dibujar**. Eso es lo que impide que la guía cueste lo que el filtro ahorra.

«À-trous» —con agujeros— es el truco que hace asequible un filtro ancho. En vez
de una pasada sobre 17×17 (289 lecturas), son tres pasadas sobre 5×5 cuyas
tomas están a 1, luego 2, luego 4 píxeles: 75 lecturas para el mismo alcance.

Medido, con la imagen sostenida en una sola muestra:

| | sin filtrar | filtrado |
|---|---|---|
| variación entre vecinos de la misma pared | 0,0806 | **0,0010** (78× menos) |
| salto de color en un borde geométrico | 0,0904 | 0,0611 |

Las dos filas juntas son la prueba entera: la primera sola la pasaría cualquier
desenfoque, y la segunda es la que dice que no lo es. Cuesta un 28 % de los
fotogramas mientras te movés y un 13 % parado, a cambio de una imagen que de
otro modo necesitaría unas treinta veces más muestras.

La fuerza baja sola a medida que se acumulan muestras: en una imagen ya
convergida no hay ruido que quitar y filtrarla solo le costaría detalle.

### Qué se ve, que un rasterizador no da gratis

- **Sombras suaves.** Las lámparas son rectángulos, no puntos. Cada muestra
  apunta a un sitio al azar del panel, así que el borde de una sombra es difuso
  en proporción a lo grande que se vea la lámpara desde ahí. Nadie lo ajustó:
  sale solo.
- **Color que sangra.** Un rayo que rebota en una pared roja lleva rojo a donde
  caiga después. Parate en un vano entre la sala roja y la verde y el suelo se
  parte por la mitad.
- **Oclusión ambiental**, en el sentido literal: un rincón está más oscuro
  porque menos rayos de los que salen de él consiguen escapar hasta una lámpara.
- **Reflejos de verdad.** La pared espejada refleja la sala que tenés detrás,
  incluidas las partes que están fuera de pantalla, porque el rayo reflejado se
  traza como cualquier otro. Un reflejo en espacio de pantalla no puede hacer
  eso por definición.

Lo más claro es mover el deslizador de **rebotes**. Con uno solo hay luz
directa: el techo queda **negro** —mira hacia abajo, no le llega nada del panel
que tiene pegado— y la sala de al lado también. Con tres o cuatro, la luz
rebotada los ilumina.

### La luz que no se traza

Cortar el camino al rebote N tira toda la luz que necesitaba N+1, y eso no es
poco. Medido contra seis rebotes, lo que captura cada uno:

| rebotes | luz capturada | coste relativo |
|---|---|---|
| 1 | 75,3 % | 1,0 |
| 2 | 89,1 % | 2,2 |
| 3 | 96,2 % | 3,7 |
| 4 | 98,5 % | 4,1 |

Pero mirá la columna del medio: **lo que falta cae a razón constante**, un 40 %
por rebote. No es casualidad — en un interior difuso cada rebote devuelve el
albedo medio por el factor de forma de lo que quedaba, que es la definición de
una serie geométrica. Y una serie geométrica tiene suma cerrada.

Así que en vez de trazar los rebotes que faltan, se estima lo que habrían
traído. A dos rebotes y con el mismo número de rayos, el error contra seis
rebotes baja de **0,071 a 0,051**.

Va en dos partes, porque reponen cosas distintas:

- La **proporcional** sigue a la luz directa del último vértice. Es la que
  recoge lo que rebota de la linterna.
- La de **fondo** llega igual a todas las caras. La luz que ya rebotó tres
  veces viene de todas partes a la vez —eso es lo que significa difusa— así que
  alcanza también a las caras que no ven ninguna lámpara. Ahí la proporcional
  multiplica por cero, y ahí es justo donde se concentra el error.

Esa segunda parte importa más de lo que parece. Subir sólo la proporcional
hasta devolver el 100 % de la luz **empeora** la imagen: aclara lo que ya
estaba claro y deja el rincón igual de negro. Reponer la cantidad correcta en
el sitio equivocado es peor que no reponerla.

Y el fondo sale de la escena —la potencia por el área emisora de las lámparas
que hay en la ventana— y no de una constante. Con el edificio apagado vale
exactamente **0**: un edificio a oscuras no tiene luz múltiple que reponer, y
una constante lo pintaría de gris.

Lo que esto **no** reproduce es dónde cae esa luz: la reparte como estaba
repartida la del último rebote, no donde habría ido. En un interior difuso se
nota poco; en una sala con un espejo enorme o una fuente muy direccional se
notaría.

### Lo que el filtro tiene que dejar en pie

Un quitarruidos guiado decide a qué píxeles vecinos hacer caso comparando su
color, y la constante que gobierna eso tiene que **cambiar con las muestras**,
porque mide cosas distintas en cada extremo: con una muestra, la diferencia de
color entre dos vecinos ES ruido, y respetarla es proteger bordes que no
existen; con sesenta es relieve de la pared, y pasarle por encima lo aplana.

Era `1,6 + 8/(n+1)`, que acierta el primer caso y falla el segundo. Medido contra
una imagen convergida, el valor que menos error da:

| muestras | conviene | antes daba | ahora da |
|---|---|---|---|
| 1-2 | ≥ 5,6 | 5,6 | 5,6 |
| 8 | ~0,5 | 2,49 | 0,60 |
| 24 | ~0,35 | 1,92 | 0,37 |
| 60 | ~0,35 | 1,73 | 0,35 |

Eso no es una recta en `1/(n+1)`: acertar en 8 deja el de 1 muestra cinco veces
demasiado firme. El término cae con el **cuadrado**: `0,34 + 21/(n+1)²`. Con
esto la textura real de una pared que sobrevive al filtro pasa del 22 % al 48 %
a nueve muestras, y del 69 % al 82 % a sesenta, con **menos** error en los dos
casos — y exactamente lo mismo mientras caminás, que es donde el filtro flojo
hace falta.

El caso de 1-2 muestras no es una curiosidad: es el estado en que está la imagen
mientras andás, porque el contador vuelve a cero cada fotograma que la cámara se
mueve.

### Qué recortar cuando no llega: resolución, nunca rebotes

Cuando el fotograma no entra en el presupuesto hay dos cosas que soltar, y no
son intercambiables. Medido a la misma fluidez, contra una referencia
convergida de cuatro rebotes a 600p:

| configuración | error |
|---|---|
| 1 rebote a 480p | 0,0889 |
| 2 rebotes a 360p | 0,0415 |
| **3 rebotes a 288p** | **0,0160** |
| 4 rebotes a 288p | 0,0135 |

Tres rebotes a menos resolución está **2,6 veces más cerca de la verdad** que
dos a más resolución, pagando exactamente lo mismo. Y el orden no cambia con el
tiempo: sale igual con cinco muestras que con noventa.

La razón es que los dos errores son de distinta especie:

- Cortar un rebote quita **luz que nunca llega**. Es sesgo: no se va con más
  muestras, no se va con más píxeles, y deja negro lo que tendría que estar
  iluminado.
- Bajar la resolución quita **detalle**. El ojo lo perdona, el reescalado lo
  suaviza, y en movimiento no da tiempo a mirarlo.

Por eso **moverse baja la resolución y no los rebotes** — dos escalones
mientras andás, de vuelta 0,3 segundos después de parar. Medido: 2,04 veces más
fluido que bajando rebotes, y con un rebote más.

### El precio: ruido, y el tiempo como solución

Una muestra por píxel es un camino al azar, y el promedio de una muestra es una
estimación muy basta. El arreglo es tiempo: el resultado se promedia en un búfer
de coma flotante fotograma tras fotograma, así que **quedarse quieto converge a
una imagen limpia en cosa de un segundo** y moverse muestra la basta. Eso no es
un atajo que esquive el trazado de rayos en tiempo real — es *cómo funciona* el
trazado de rayos en tiempo real, menos el eliminador de ruido por hardware.

Cuánta historia se reaprovecha mientras te movés **no depende de si te moviste,
sino de cuánto se movió la imagen**. La primera versión la fijaba en un tercio
siempre que hubiera movimiento, y eso estaba mal de una forma que solo se ve
jugando: girar sobre el sitio emborronaba todo mientras caminar se veía bien. La
razón es que las dos cosas mueven la imagen cantidades muy distintas — un paso
desplaza una pared de cuatro metros un grado o dos; un golpe de ratón gira la
vista treinta. Promediar tres fotogramas es invisible en el primer caso y es una
estela en el segundo, porque los tres fotogramas no tienen nada en común.

Así que la mezcla sigue el desplazamiento de la imagen: un giro lento conserva
casi toda la historia y se mantiene limpio, un golpe seco no conserva nada y
vuelve nítido (y ruidoso). Medido: quieto `1/n`, girando a 20 °/s mezcla 0,26,
girando a 200 °/s mezcla 1,0. El deslizador **suavizado** escala todo eso, y en
0 nunca reaprovecha un fotograma, para quien prefiera grano a cualquier estela.

### Cómo está hecho

Todo se traza contra **cajas alineadas a los ejes** con el método de las
rebanadas, que es exacto y cuesta unas veinte operaciones. Un edificio son
cajas, así que no hay malla, ni BVH, ni un solo test de triángulo.

### La rejilla de aceleración

La primera versión probaba las 59 cajas con cada rayo, para el rayo primario y
otra vez para cada rayo de sombra en cada rebote. Es lo más simple que funciona
y escala de la peor manera: duplicá el edificio y duplicás el coste de cada
píxel, esté la otra mitad delante o detrás.

El arreglo es el más viejo del trazado de rayos. Partir el mundo en celdas,
anotar qué cajas toca cada una, y recorrer el rayo celda por celda con un
**DDA** —el mismo algoritmo de Bresenham, pero avanzando por celdas— probando
solo lo que hay en la celda en la que estás. En cuanto el impacto más cercano
cae **dentro** de la celda actual, nada de una celda posterior puede estar más
cerca, y se para.

Rejilla y no BVH porque **el edificio ya es una rejilla**: salas en retícula,
paredes sobre las líneas. Una estructura que calca los datos no cuesta nada de
construir, no tiene árbol que descender, y recorrerla son doce líneas de
aritmética sin pila — lo cual importa, porque GLSL ES 1.0 no tiene recursión ni
arrays dinámicos con los que fingir una.

Un detalle que una rejilla plana resuelve mal: el suelo y el techo son losas
únicas que cubren todo el complejo, así que caen en **todas** las celdas y un
rayo que cruza tres las prueba tres veces. Eran la mitad de lo que había en cada
celda. Por eso una caja cuya huella cubre casi toda la rejilla se saca a una
lista corta que se prueba **una vez por rayo**, antes de empezar a caminar.

Medido sobre el plano de 59 cajas con el que se desarrolló, a 3 rebotes y 5
luces:

| | cajas probadas por píxel | fps (SwiftShader) |
| --- | --- | --- |
| Sin rejilla | 398 | 16,1 |
| 4×4 | 130 | 19,1 |
| 6×6 | 125 | 20,1 |
| **8×8** | **67** | **26,8** |
| 10×10 | 71 | 25,9 |
| 12×12 | 75 | 24,5 |

**5,9× menos cajas probadas.** Más fino de 8×8 y los pasos del DDA se comen lo
que ahorran las celdas más vacías. Las cajas probadas por píxel son la cifra que
vale: no dependen del hardware en que se midió, y los fps de ahí salen de un
rasterizador por software.

Y la comprobación que de verdad importa de una optimización: **no cambia la
imagen**. Las vistas de normales y de distancia no tienen azar, así que con
rejilla y sin ella tienen que salir idénticas bit a bit — se comprueba desde
cuatro posiciones y ángulos en la suite. El botón de los ajustes la apaga, para
que la ganancia se pueda ver en vez de creerla.

El edificio viaja a la GPU **como una textura**, no como uniformes:
`MAX_FRAGMENT_UNIFORM_VECTORS` es 4096 en un escritorio y puede ser 224 en un
teléfono, y un edificio no entra en 224 en ninguna parte.

Tres piezas del framework nacieron aquí:

| Pieza | Para qué |
| --- | --- |
| `components/render/RenderTarget` | Dibujar fuera de pantalla, y **leer lo que dibujaste**. Pide float, cae a medio float y por último a bytes, y dice cuál consiguió: promediar mil muestras en 8 bits son mil muestras cuantizadas a 8 bits, y el bandeado no se va nunca. |
| `components/render/ScreenPass` | Un fragment shader corrido sobre cada píxel, con los uniformes descubiertos del programa ya enlazado en vez de declarados dos veces. |
| `components/controls/FirstPerson` | Caminar desde dentro: captura del ratón, cabeceo recortado, movimiento normalizado antes de escalar, y colisión eje a eje para deslizarse por una pared en vez de quedarse pegado. |
| `components/input/TouchPad.stick()` | Un stick analógico: el knob sigue al dedo hasta el borde, captura el puntero (deslizarse fuera del disco sigue dirigiendo en vez de caer a cero a mitad de giro) y tiene zona muerta, porque una cámara que deriva sola es insoportable. |

### Rendimiento, con honestidad

Las cifras que puedo medir aquí salen de un rasterizador **por software**
(SwiftShader), que para esto es entre dos y tres órdenes de magnitud más lento
que una GPU: 20 fps a 225×155. No sirven para predecir lo que vas a ver. Por eso
el panel trae deslizadores de **resolución de trazado** (del 25% al 100% del
lienzo) y de **rebotes**: si va lento, bajá la resolución primero.

## El Muro: el segundo juego

`muro.html` es un rompeladrillos, y está aquí porque es de una forma distinta a
El Bosque. Sin hoja de sprites, sin cámara que sigue a nadie, sin mapa de
casillas. Lo que usa en cambio son las partes que un juego cenital de recoger
cosas no toca nunca.

Tirá el muro sin que se te caiga la pelota. **Mové con el ratón** o con **A/D**,
**Espacio** lanza, **P** pausa, **M** silencia, **F** pantalla completa — y en el
móvil hay mandos en pantalla.

Tres cosas son diseño y no fontanería, y son las tres que deciden si se puede
jugar:

- **La pala apunta.** Dónde pega la pelota en la pala decide el ángulo con el
  que sale. Sin eso la trayectoria es fija y el jugador es un espectador; con
  eso, la pala es una mira.
- **La pelota nunca sale plana.** Un rebote que la deja casi horizontal la manda
  a rasar diez segundos, y eso no es dificultad, es esperar. Los ángulos muy
  bajos se empujan de vuelta hacia arriba.
- **Se mueve en pasos cortos.** A casi cinco unidades por segundo y con
  ladrillos de 0,2 de alto, un frame largo la pasaría limpia a través del muro
  sin llegar a solaparse con nada. Ningún paso es más largo que su propio radio.

Lo que reusa del framework, sin tocarlo:

- **El rebote es `collide`** del paquete de física, contra el contorno real de
  cada ladrillo, y la reflexión es `reflect` del de armas. De una esquina salen
  bien porque el manifiesto trae la normal correcta.
- **La pala sigue al puntero con `camera.screenToWorld`**, la misma llamada que
  hace la batalla de tanques en 3D.
- **Los seis sonidos pasan por `app.audio`**, con el tono del ladrillo variado
  por `rate` según lo duro que fuera: un solo archivo, tres notas.
- **Las reglas son puras.** `muro/level.js` no sabe nada de GL: dado un número
  de nivel devuelve el muro, y el mismo nivel 3 es el mismo muro siempre.

Y es la página que usa dos cosas que el framework tenía y no usaba nadie:
`app.watchResize()`, para que el búfer de dibujo siga a la caja CSS a la
densidad del dispositivo en vez de ser un 800×600 fijo estirado por el
navegador, y `app.toggleFullscreen()`. El campo mide lo que mide en unidades de
mundo y la escena ajusta el zoom de la cámara a la proporción que tenga la
ventana, así que cambiar de tamaño cambia cuánto ves **alrededor** del campo y
nunca cuánto ves **del** campo.

## El Bosque: un juego completo

`bosque.html` es la prueba de que todo lo anterior sirve para algo. **Menú →
partida → resultado**, con tres dificultades y mejor marca.

Juntá todas las bellotas antes de que se acabe el tiempo. Los árboles no se
cruzan. **WASD** o flechas, **P** pausa, **Esc** vuelve al menú — y en el móvil
hay mandos en pantalla.

Usa, sin excepción, todo lo que hay en el framework: el cargador declara la hoja
y los sonidos en el `preload` de la partida, los sprites y las capas dibujan el
bosque, el animador lleva el ciclo de andar, la cámara sigue al personaje con
límites de mapa, y la entrada hace que un dedo y una tecla no puedan
contradecirse.

### Colisión que se desliza

El mapa es una rejilla y algunas casillas son sólidas. Lo interesante es cómo se
resuelve el choque: **un eje a la vez**.

```js
if (dx !== 0 && !blocked(x + dx, y)) x += dx;
if (dy !== 0 && !blocked(x, y + dy)) y += dy;
```

Probar los dos a la vez y deshacer los dos es la versión que sale primero, y es
la razón por la que un personaje **se clava** en una pared en vez de deslizarse
a lo largo: empujar en diagonal contra un muro cancela también la componente que
sí habría funcionado.

El cuerpo del jugador es además más estrecho que su dibujo, a propósito: una caja
de colisión que calca al personaje se siente injusta, porque los hombros se
enganchan en huecos por los que claramente estabas apuntando.

## Rendimiento

Tres cosas, medidas sobre El Bosque (1397 sprites, Chromium con rasterizado por
software):

### La proyección se calcula una vez, no mil cuatrocientas

`Shape.draw` construía una matriz de proyección **por forma y por frame** —
trabajo idéntico repetido — más una matriz modelo-vista y tres arrays sueltos
para los argumentos de translate/rotate/scale. Unos siete mil objetos
desechables por frame, que luego hay que recoger.

Ahora la proyección se cachea por canvas y se rehace solo si cambia la relación
de aspecto, y las matrices salen de un buffer reutilizado. Dibujar es síncrono y
nunca reentrante, así que compartir ese buffer es seguro.

**Coste de CPU de la pasada de dibujo: 10,5 ms → 6,0 ms.**

Además arregla un acoplamiento que era un bug esperando: el campo de visión y la
profundidad estaban escritos **dos veces** —en `Shape.draw` y en
`Camera.viewExtents`— y tenían que coincidir sin que nada lo dijera. Cambiar la
profundidad de una forma desajustaba en silencio los límites de mapa de la
cámara. Ahora viven en `components/render/projection.js` y nada más.

### No se dibuja lo que no se ve

`app.culling = true` descarta las entidades que no pueden estar en pantalla. En
el bosque eso es **57 de 1397**.

**Frame: 51,9 ms → 25,3 ms (51% menos).**

Está apagado por defecto, y el radio de recorte es un círculo que envuelve la
forma —generoso a propósito—: esconder algo que sí se veía se nota como cosas
que aparecen de golpe en el borde, y eso es mucho peor que dibujar algún quad de
más. La prueba de esto no compara píxeles (la animación avanza entre capturas y
eso daba falsos positivos), sino que **proyecta cada vértice con las matrices
reales** y comprueba que nada de lo que cae dentro del volumen de vista quede
descartado.

### Lo que no se optimizó

Las llamadas a GL siguen siendo una por forma. Agruparlas en lotes por textura
es la siguiente ganancia, y es un cambio grande; con el culling puesto, las 57
formas que quedan no lo justifican todavía.

## 3D

Las mismas ocho demos existen también en tres dimensiones, en `demos3d/`. No es
un motor aparte: es **una capa de render más** dentro del mismo framework, y la
simulación se comparte tal cual.

```js
App.boot({ title: "Hola 3D" }, (app) => {
    const camera = app.use3D();
    camera.orbit({ yaw: 25, pitch: 20, distance: 10 });

    app.add(new Mesh(app.gl, boxGeometry({ width: 2, height: 2, depth: 2 }))
        .setColor({ red: 0.9, green: 0.4, blue: 0.2 })
        .init());
});
```

`app.use3D()` cambia tres cosas y devuelve la cámara: enciende el **búfer de
profundidad** (para que una cara cercana tape una lejana en vez de ganar la que
se dibujó última), enciende el **descarte de caras traseras** (para no
rasterizar el interior de un sólido) y sustituye la cámara plana por una que
tiene posición y objetivo en vez de centro y zoom.

### Lo que hace que 3D parezca 3D

**La luz.** Sin sombreado, una esfera es un círculo y un cubo un hexágono. Lo
que da volumen es que cada cara recoja la luz de forma distinta, así que el
programa iluminado es el que se usa por defecto. En `shapes3d.html` hay un botón
para apagarla, y merece la pena verlo: la misma geometría, los mismos colores, y
de golpe ningún volumen.

El sombreado se calcula **por fragmento**, no por vértice: en un cubo da igual,
pero en una esfera con pocos segmentos el sombreado por vértice muestra los
triángulos como bandas.

**Las normales.** No pueden viajar en la matriz modelo-vista: con una escala no
uniforme salen torcidas y la iluminación se desliza sobre la superficie. De ahí
la matriz normal, que es la inversa traspuesta de la 3×3 superior.

Y de ahí también que **un cubo tenga 24 vértices y no 8**: cada esquina pertenece
a tres caras que miran a tres sitios distintos, y un vértice lleva una sola
normal. Comparte las esquinas y el cubo se sombrea como un globo mal inflado. Una
esfera **sí** comparte vértices, porque su normal de verdad es continua: en una
esfera unitaria la normal *es* la posición.

### Mallas y geometría

`Mesh` es a 3D lo que `Shape` a 2D, y a propósito tiene la misma forma —
`position`, `rotation`, `scale`, `setColor`, `draw(camera)`, `cullRadius`— para
que el motor dibuje cualquiera de los dos sin saber cuál tiene.

Los constructores (`boxGeometry`, `sphereGeometry`, `cylinderGeometry`,
`coneGeometry`, `planeGeometry`, `torusGeometry`, `prismGeometry`) devuelven
siempre `{ positions, normals, uvs, indices }`, así que una malla hecha a mano
es exactamente igual de válida que una caja.

**Láminas de dos caras.** El descarte de caras traseras asume que una malla es un
sólido cerrado con un interior que nadie ve. Un billboard, una hoja o una bandera
son *láminas*: tienen dos exteriores, y el descarte las hace desaparecer desde
uno de ellos. `mesh.setDoubleSided(true)` las dibuja por ambos lados, y el shader
voltea la normal hacia quien mira para que la cara de atrás no salga negra.

### La cámara

```js
camera.orbit({ yaw, pitch, distance });   // gira alrededor del objetivo
camera.lookFrom(posicion, objetivo);      // colocada a mano
camera.follow(punto, dt);                 // persecución
camera.rayFromScreen(clientX, clientY, canvas);   // píxel → rayo (solo 3D)
```

### Las dos cámaras hablan el mismo idioma

`Camera` y `Camera3D` responden las dos mismas preguntas, con los mismos nombres
y los mismos argumentos, así que una escena puede cambiar una por la otra sin
reescribir cómo lee la entrada:

```js
camera.project(punto, canvas);                    // mundo → píxeles del canvas
camera.screenToWorld(clientX, clientY, canvas);   // píxeles de cliente → mundo
```

La regla de los píxeles, y es la misma para las dos:

- **los que entran son de cliente** — es lo que da un evento de puntero
  (`e.clientX`), así que quien llama nunca tiene que restar un `getBoundingClientRect`;
- **los que salen son del canvas** — es lo que necesita un overlay posicionado
  con CSS.

Vivía en dos convenciones distintas: la cámara 2D restaba el rect por dentro y
la 3D esperaba píxeles ya relativos al canvas. Dos cámaras, dos idiomas para el
mismo trabajo, y un desfase del margen entero que solo se nota apuntando. La
conversión está ahora en un solo sitio, `components/render/screen.js`.

Lo único que las separa lo impone la geometría: en 3D `screenToWorld` corta el
rayo contra un plano horizontal (`{ height }`, por defecto el suelo) y devuelve
`null` si el píxel apunta al cielo. La 2D nunca devuelve `null`, porque un mundo
plano no tiene cielo al que apuntar. Al revés, `project` devuelve `null` en 3D
para lo que queda detrás de la cámara y nunca en 2D.

El cabeceo se recorta justo antes de la vertical: a exactamente 90° la dirección
de vista queda paralela al vector «arriba», la matriz colapsa y el mundo gira un
frame entero. Es el clásico salto de gimbal, y clamparlo es más barato que
explicarlo.

### Lo que **no** cambió

La parte interesante del port es lo que se pudo dejar quieto:

- **Balística** — `tanks3d` y `drive3d` llaman a `resolveShot` del paquete 2D sin
  tocarlo. Penetración, rebote y la regla del ángulo son *simulación*, y a la
  simulación le da igual en cuántas dimensiones la dibujes. En estas escenas la
  geometría del impacto vive entera en el plano horizontal, así que las
  componentes XZ entran como el par (x, y) que el modelo espera.
- **La batalla entera** — `drive3d` no es una segunda implementación de
  `controls/driveDemo.js`: es la misma simulación vista desde detrás del casco.
  Mismos `TANK_DESIGNS`, mismo `TankController`, mismo `Gearbox`, misma
  `TankAI`, mismo `AutoAim`, mismo `Weapon` y mismo blindaje por cara. El mapa
  se genera con la misma semilla, así que es el mismo campo bloque a bloque. El
  puente entre los dos mundos son dos funciones:

  | simulación   | vista                                        |
  | ------------ | -------------------------------------------- |
  | `x`          | `x`                                          |
  | `y`          | `z` (en 3D el suelo es XZ)                   |
  | rotación θ   | guiñada −θ (2D gira antihorario con +Y adelante) |

  Cada tanque conserva sus formas 2D, que **no se dibujan nunca**: son los
  *cuerpos*. El SAT corre sobre el contorno del casco, el rayo del proyectil
  encuentra qué arista cruzó y `Armor.forHull` convierte esas mismas aristas en
  placas frontal/lateral/trasera. El casco 3D es ese contorno extruido con
  `prismGeometry`, y por eso el morro en cuña del cazacarros rebota proyectiles
  en tres dimensiones exactamente por la razón por la que lo hace en dos: 30 mm
  golpeados a 70° cuentan como 90.
- **Tren motriz** — `dyno3d` usa el mismo `Engine` y el mismo `Gearbox` en modo
  mecánico. Una curva de par no cambia con un eje más.
- **El mapa del bosque** — `bosque3d` importa `generateForest` y
  `moveWithCollision` de `game/forest.js` línea por línea. Las mismas casillas,
  la misma colisión que se desliza, las mismas bellotas. Solo cambia el dibujo.
- **Escenas, assets, entrada e interfaz** — idénticos. `bosque3d` tiene sus tres
  escenas con el mismo `SceneManager`.

## Formas disponibles

Todas extienden `Shape` y comparten la misma API fluida. Los constructores
reciben el contexto WebGL y un objeto de opciones:

| Forma            | Opciones                          | Notas                                   |
| ---------------- | --------------------------------- | --------------------------------------- |
| `Rectangle`      | `{ width, height }`               |                                         |
| `Square`         | `{ size }`                        | Rectángulo de lados iguales             |
| `Triangle`       | `{ width, height }`               | Isósceles, vértice hacia arriba         |
| `Circle`         | `{ radius, segments }`            | `segments` controla la suavidad         |
| `RegularPolygon` | `{ sides, radius }`               | Polígono regular de N lados             |
| `Polygon`        | `{ points: [{x, y}, ...] }`       | Convexo (relleno con `TRIANGLE_FAN`)    |

### Métodos comunes (encadenables)

- `setColor({ red, green, blue, alpha })` — canales en `0..1` (por defecto 0, alpha 1)
- `setPosition({ x, y })`
- `setScale({ x, y })`
- `setRotation(grados)` — sentido antihorario
- `setDepth(z)` — distancia a la cámara (por defecto `-6`)
- `init()` — sube la geometría a la GPU; llámalo **al final** de la cadena

El coordenado es espacio-mundo con cámara en perspectiva; con la profundidad por
defecto (`-6`) el área visible ronda `x ∈ [-3.3, 3.3]`, `y ∈ [-2.5, 2.5]`.

## Estado y hoja de ruta

Consulta el [CHANGELOG](./CHANGELOG.md) para los cambios recientes y el
[ROADMAP](./ROADMAP.md) para el trabajo planificado (múltiples entidades,
animación con delta-time, tooling, etc.).

## Licencia

Ver [LICENSE](./LICENSE).
