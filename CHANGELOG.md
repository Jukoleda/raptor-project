# Changelog

Todos los cambios notables de este proyecto se documentan en este archivo.

El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/).

## [0.26.0] - 2026-12-31

### Arreglado
- **Correr dejaba de funcionar en cuanto el teléfono se ponía lento.** Las dos
  ventanas de tiempo del doble toque —cuánto puede durar un toque y cuánto
  puede pasar entre dos— se miden con los sellos de tiempo de `pointerdown` y
  `pointerup`, y esos eventos los entrega el hilo principal: mientras dura un
  fotograma, el hilo está ocupado y los eventos esperan.

  Con 300 ms de ventana sobre un fotograma de 16 ms sobra sitio. Sobre uno de
  140 ms la ventana son dos fotogramas. Medido en un Galaxy A55 emulado, un
  toque de 70 ms se entrega como uno de **478 ms a 7 fps** y como uno de
  **17.600 ms a 0,2 fps** — el umbral de «toque corto» son 260, así que el
  primer toque no contaba nunca y el gesto era imposible de hacer.

  Ahora los dos mínimos suben con lo que cuesta un fotograma, que la aplicación
  le pasa al stick cada medio segundo junto con los fps que ya medía para la
  resolución automática. Comprobado en el teléfono emulado: 2,73 m caminando
  contra **6,24 m corriendo** en cuatro segundos, con 17 m libres delante.
- La prueba que ya existía no podía ver esto: fabrica sus propios
  `PointerEvent`, que llevan el sello de tiempo del momento en que se
  construyen, así que el retraso del hilo nunca aparece. La nueva impone los
  tiempos a mano y afirma el par que importa — el mismo gesto no corre con
  fotogramas cortos y sí con fotogramas largos.
- Dos comprobaciones más, de lo que se revisó a mano en el teléfono: que el dedo
  alcance los tres botones (que viven **dentro** de la mitad de mirar) y que
  arrastrarlo encima de uno no gire la cámara.
- `a.scaleIndex = 0` en la suite de los sticks era una línea que no hacía nada:
  esa propiedad no existe, y lo que reasigna los búferes es `setScale`.
- La prueba de que la rejilla da una imagen idéntica bit a bit leía a los 1800
  ms de teletransportar al jugador, y teletransportarlo cuenta como movimiento:
  la resolución baja y vuelve 0,3 s después de parar, reasignando los búferes.
  La PRIMERA lectura tras un salto caía sobre un búfer recién reasignado y la
  segunda no, así que dos imágenes que tienen que ser idénticas no lo eran — y
  lo que fallaba no era la rejilla, era el momento de mirar.

  Esperar a que la resolución esté asentada no basta, y cuesta ver por qué:
  justo después del salto el bucle de dibujo todavía no ha corrido, así que la
  bandera sigue en falso y la espera sale enseguida. Lo que no se puede
  confundir es el contador de muestras — cualquier cosa que reasigne los
  búferes lo pone a cero — así que ahora exige tres muestras, que es exigir tres
  fotogramas con este tamaño y estos ajustes.

## [0.25.0] - 2026-12-31

### Cambiado
- **El quitarruidos conserva la textura de las paredes.** El deslizador ya
  estaba al 100 % por defecto, así que no había nada que subir; lo que había
  era un ajuste mal puesto detrás.

  El filtro decide a qué píxeles vecinos hacer caso comparando su color, y la
  constante que gobierna eso tiene que ser floja cuando hay ruido y firme cuando
  no: con una muestra, la diferencia de color entre dos vecinos ES ruido, y
  respetarla es proteger bordes que no existen; con sesenta es relieve de la
  pared, y pasarle por encima lo aplana.

  Era `1,6 + 8/(n+1)`, y eso acierta el primer caso y falla el segundo: el suelo
  quedaba cinco veces más alto de la cuenta. Medido contra una imagen convergida,
  el valor que menos error da:

  | muestras | conviene | antes daba | ahora da |
  |---|---|---|---|
  | 1-2 | ≥ 5,6 | 5,6 | 5,6 |
  | 8 | ~0,5 | 2,49 | 0,60 |
  | 24 | ~0,35 | 1,92 | 0,37 |
  | 60 | ~0,35 | 1,73 | 0,35 |

  No es una recta en `1/(n+1)`: acertar en 8 deja el de 1 muestra cinco veces
  demasiado firme. Ahora el término cae con el **cuadrado**:
  `0,34 + 21/(n+1)²`.

  Resultado, contra una referencia sin filtrar de 160 muestras:

  | muestras | error antes → ahora | textura real conservada |
  |---|---|---|
  | 2 (caminando) | 0,0274 → 0,0274 | 26 % → 26 % |
  | 9 | 0,0245 → **0,0190** | 22 % → **48 %** |
  | 25 | 0,0218 → **0,0183** | 32 % → **62 %** |
  | 60 | 0,0189 → **0,0175** | 69 % → **82 %** |

  Igual mientras caminás y mejor en todo lo demás, en las dos métricas a la vez.
  No había que elegir entre limpio y nítido: el filtro estaba pasando por encima
  de bordes de verdad, y eso también es error.

### Arreglado
- La prueba de que el filtro quita ruido medía con `smoothing = 0` para sostener
  la imagen en una muestra, y eso **no es ningún estado del juego**: el contador
  de muestras sigue subiendo, así que medía la fuerza de filtro de nueve
  muestras aplicada a una imagen de una — cuatro veces más firme de lo que sale
  al caminar de verdad. Ahora mide el primer fotograma tras un reinicio, que es
  el estado real, y la relación pasa de un 1,5× a un **40,6×**.
- Nueva comprobación: el filtro conserva la textura **dentro** de una misma
  pared, y no sólo los saltos entre caras distintas. Sin ella, aplanar el
  relieve no hacía fallar nada: la prueba de bordes sólo mira entre superficies,
  y la de quitar ruido premia precisamente aplanar.
- Un comentario que había quedado huérfano sobre `get tail()`, describiendo algo
  que ya no estaba ahí.

## [0.24.0] - 2026-12-30

### Cambiado
- **Moverse baja la resolución, no los rebotes.** Hasta ahora era al revés: dos
  rebotes en movimiento y tres quieto. Suena razonable —la imagen se tira al
  fotograma siguiente igual— y es el peor de los dos cambios posibles.

  Medido a la misma fluidez, contra una referencia convergida de cuatro rebotes
  a 600p:

  | configuración | error |
  |---|---|
  | 1 rebote a 480p | 0,0889 |
  | 2 rebotes a 360p | 0,0415 |
  | **3 rebotes a 288p** | **0,0160** |
  | 4 rebotes a 288p | 0,0135 |

  Tres rebotes a menos resolución está **2,6× más cerca de la verdad** que dos
  a más resolución, pagando lo mismo. Y el orden no cambia con el tiempo: sale
  igual con cinco muestras que con noventa.

  La razón es que los dos errores son de distinta especie. Lo que falta por
  cortar rebotes es **sesgo**: luz que nunca llega, que no se va con más
  muestras y que deja negro lo que debería estar iluminado. Lo que falta por
  bajar resolución es **detalle**, y el ojo lo perdona — sobre todo en
  movimiento, que es justo cuando se baja.

  Resultado medido andando, a 480p fijos y tres rebotes: **2,04× más fluido que
  antes, y con un rebote más**. Quieto no cambia nada.

  La resolución vuelve 0,3 s después de parar. Se cambia en la transición y no
  cada fotograma: son cinco texturas que reasignar, y hacerlo al empezar a
  andar cuesta un fotograma en el único momento en que nadie lo mira.
- La resolución automática **no mide mientras te movés**. Con la resolución ya
  bajada a mano los fotogramas suben solos, y dejársela leer sería enseñarle
  que el nivel alto va fluido, subirlo, y descubrir al parar que no.

### Arreglado
- La página arrancaba **dos escalones por debajo** de la resolución pedida
  durante los primeros 0,3 s, porque el contador de quietud empezaba en cero y
  no en «lleva un rato quieto», que es la verdad al abrir.
- Dos pruebas que comparan dos configuraciones (**la ruleta rusa** y **una
  lámpara por importancia contra cuatro**) tomaban la primera lectura nada más
  montar la escena y la comparaban con la segunda: arranque en frío contra
  régimen. Medido, repetir la MISMA lectura dos veces difiere un 0,01 %, pero la
  primera tras montar la escena se desvía hasta un 3 %. Con una lectura de
  calentamiento descartada, la ruleta pasa de un 6,07 % de diferencia a un
  **0,03 %** y la importancia de un 2,47 % a un **0,05 %**: los dos estimadores
  estaban bien desde el principio, lo que estaba mal era la comparación.

## [0.23.0] - 2026-12-30

### Arreglado
- **El generador de números al azar estaba sesgado, y desde el principio.**
  `rand()` encadenaba `hash11` sobre flotantes consecutivos. Media 0,49560 en
  vez de 0,5, y χ² de uniformidad **2317** contra un ideal de 9 (el umbral al
  1 % es 21,7). En dos dimensiones —que es como se pide una dirección— χ² de
  **13 620** contra un umbral de 310: algunas direcciones del hemisferio salían
  un **30 % más a menudo** que otras y otras un 22 % menos.

  Eso no es ruido: es que la luz indirecta iba sistemáticamente a sitios
  equivocados, y con más muestras no se iba. La escena se renderizaba medio por
  ciento oscura. Ahora `rand()` indexa el hash en vez de encadenarlo, y mueve
  las dos componentes con el índice en lugar de una: χ² de **12 y 252** contra
  ideales de 9 y 255. Hay una prueba con los dos estadísticos.

### Añadido
- **La luz que no se traza, estimada en vez de tirada.** Cortar el camino al
  rebote N tira toda la luz que necesitaba N+1, y no es poco: con dos rebotes
  falta el 11 % de la luz de la sala, con uno el 25 %. Pero lo que falta no es
  arbitrario — en un interior difuso cada rebote devuelve una fracción fija de
  lo que quedaba, así que es una **serie geométrica**, y una serie geométrica
  tiene suma cerrada.

  Medido contra seis rebotes, a dos rebotes y con el mismo número de rayos:
  **0,071 de error sin la cola, 0,051 con ella — 1,4× más cerca, gratis.**

  Va en dos partes porque reponen cosas distintas. La **proporcional** sigue a
  la luz directa del último vértice y es la que recoge lo que rebota de la
  linterna. La de **fondo** llega igual a todas las caras, incluidas las que no
  ven ninguna lámpara: ahí la proporcional multiplica por cero, y ahí es donde
  se concentra el error. Subir sólo la proporcional hasta devolver el 100 % de
  la luz *empeora* la imagen (0,111 contra 0,100), porque aclara lo que ya
  estaba claro y deja el rincón igual de negro.

  El fondo sale de la escena —potencia por área emisora de las lámparas de la
  ventana— y no de una constante: con el edificio apagado vale exactamente 0,
  porque un edificio a oscuras no tiene luz múltiple que reponer.
- **El punto dentro del píxel y la dirección del primer rebote se reparten**
  en vez de sortearse. Cada uno lleva un desplazamiento propio del píxel más un
  avance por un irracional con el número de muestra, calculado en la CPU porque
  en float de 32 bits la secuencia se degrada a escalones a los pocos miles de
  muestras. Sólo esas dos parejas: el primer intento repartió todas las
  dimensiones con dos irracionales alternados y eso emparejó «qué lámpara» con
  «dónde en ella», que no se ve como ruido sino como que el brillo converge a
  otro número.
- Deslizador «Luz que no se traza» en Ajustes, para ver qué repone.

### Cambiado
- **Todo el sonido vive en `salas/sounds.js`.** Estaba dentro del renderizador,
  y lo que se veía ahí era el desorden que delata a una mezcla: una
  declaración con sus dos comentarios cien líneas por encima de la única
  función que la usaba, porque algo nuevo se insertó en medio y los separó. Los
  cuatro timbres compartían además el mismo preámbulo de seis líneas repetido
  cuatro veces, que ahora es una función. `salas/main.js` baja de 1785 a 1575
  líneas.

## [0.22.0] - 2026-12-30

### Cambiado
- **Una sombra se va en cuanto la mirás**, no cuando la alumbrás. Son dos cosas
  distintas y de las dos la que da miedo es la primera: la barra de los ojos
  emite, así que se la ve a oscuras, y lo que la echa es que te des la vuelta
  hacia ella. **0,21 s** desde que entra en el centro de tu vista hasta que no
  está — lo justo para que no llegues a enfocarla.
  - **De reojo aguanta.** El cono es de 26° a cada lado del centro, no el campo
    de visión entero: con el campo entero no se la vería nunca, porque se iría
    antes de entrar en cuadro. Medido: a 30° y a 45° aguanta indefinidamente.
  - Y meterse va cuatro veces más rápido que salir (0,13 s contra 0,42). Al
    mismo ritmo, desde que la mirás hasta que no está pasaba medio segundo
    igual, que es exactamente lo que había que quitar.
- El modo pasa a llamarse «Solo / Con sombras» en el selector, y cambiarlo ya
  **no te borra la partida**.

### Añadido
- **Cada sombra canta**, como una langosta. Una langosta no hace un tono: hace
  un tren de ~70 pulsos por segundo, cada uno un diente del raspador contra el
  ala. El timbre sale del ritmo de los pulsos, no de la forma de onda — por eso
  un seno con vibrato suena a sintetizador y esto suena a bicho. Cada una lleva
  su velocidad de pulso y su tono: tres iguales se oyen como una sola fuente
  ancha. Y va en ráfagas, porque un zumbido continuo se vuelve ruido de fondo
  en diez segundos.
- **Tus pasos.** Se disparan por **distancia recorrida** y no por tiempo, así
  que el ritmo sale solo de lo rápido que vayas y empujar contra una pared no
  suena: medido, una pisada cada 1,01 m andando, y 0 pisadas en dos segundos y
  medio contra un tabique.
- Dos deslizadores en Ajustes: «Canto de las sombras» y «Tus pasos».

### Arreglado
- **Ganar y hacer clic no reiniciaba.** Mostrar el cartel dejaba el ratón
  capturado por el lienzo, así que el clic iba al lienzo y no al cartel: había
  que apretar Escape primero. Ahora el cartel suelta el ratón al salir, y el
  clic que reinicia lo vuelve a capturar.
- **En la partida nueva no se podían tocar los interruptores**, y la `E` tiraba
  una bengala. Reiniciar olvidaba las sombras y nada más: la partida siguiente
  arrancaba con `won` puesto y las seis salas encendidas, pulsar una llave
  devolvía `false`, y la `E` caía al `else`. Visto desde dentro parecía un
  problema de los interruptores y no tenía nada que ver con ellos.
- **Una sombra se puede clavar para medirla** (`place(..., { pin: true })`). Lo
  que define a estas cosas es que se van cuando las mirás, así que toda prueba
  que intente fotografiarla fotografiaba una sala vacía y concluía que no
  estaba en la escena. Con el clavo, el pico de los ojos a 10,2 m en una sala
  apagada mide **13 351×** el del cuarto vacío.
- **La pantalla de entrada describía al bicho que se quitó dos versiones
  antes** — «algo te busca por el ruido de tu luz», «vas a oírla irse» — y lo
  que había debajo decía que las sombras «se van si les das con la luz», que ya
  tampoco era verdad. Se quedó porque nadie lee la pantalla de entrada de su
  propio juego: se la salta a ciegas desde la segunda vez. Hay una prueba que
  busca esas frases.
- **Dos suites de pruebas no se ejecutaban nunca.** Estaban declaradas después
  del bucle que las ejecuta: se registraban, nadie las llamaba, y el resumen
  decía «todo en verde» sin haberlas mirado. Una de ellas era la del relieve y
  las llaves, añadida la versión anterior. Ahora declarar una suite tarde lanza
  un error con el motivo. Un test que no corre es peor que no tenerlo, porque
  además dice que sí.

## [0.21.1] - 2026-12-30

Repaso de limpieza. No cambia nada de lo que se ve: la imagen sale idéntica a
muestras iguales, comprobado.

### Añadido
- **El build rechaza claves repetidas dentro de un mismo objeto.** Dos veces en
  este proyecto una clave duplicada —las dos en el handle de depuración de Las
  Salas, que tiene cien entradas— devolvió algo razonable pero de otra cosa.
  JavaScript no se queja: se queda con la última, en silencio, y `node --check`
  tampoco dice nada porque es código válido. Ahora el bundle no se escribe.
  Comprobado reintroduciendo el fallo exacto: lo caza.

### Cambiado
- **El test de caja del trazador estaba escrito tres veces** —sin rejilla,
  cajas grandes, y dentro de cada celda— y es el bucle más interno de todo el
  renderizador. Ahora es una función. Medido a muestras fijas: la imagen sale
  **igual al 0,00 %**, y la velocidad da 0,97× / 0,97× / 1,02× / 1,11× según el
  orden en que se midan, o sea nada.
- **La cámara se declaraba dos veces en GLSL** y se mandaba dos veces desde
  JavaScript, una por pase. Los dos pases tienen que verla igual: el de
  presentación dibuja el halo de las chispas encima de lo que trazó el primero,
  así que una diferencia de un uniforme pone el halo a un lado de la chispa.
- **El punto del ojo se armaba a mano en cinco sitios.** De ahí sale la cámara,
  el haz, el origen de una bengala y los oídos; cinco sitios son cinco sitios
  donde `eyeHeight` puede quedarse fuera.

### Quitado
- `salas/pathfind.js` y su suite. Buscaba camino por el hash sin mirar una sola
  caja, y era para el perseguidor: desde que las sombras no caminan, no lo
  llama nadie. Está en el historial si algo vuelve a necesitar andar.
- `makeNoise()`, que había quedado como función vacía llamada desde tres
  sitios «por si acaso», y dos importaciones sin usar.
- Los comentarios que describían al perseguidor en código que ya es de las
  sombras.

### Medido de paso
- El brillo medio de una escena **todavía está subiendo a 28 muestras**: 10 dan
  0,441 y 28 dan 0,525. Comparar dos builds a tiempo fijo compara la velocidad
  del emulador, no la imagen — es lo que hizo que un A/B diera «5,9 % distinto»
  cuando los dos archivos daban los dos valores.

## [0.21.0] - 2026-12-30

### Añadido
- **Gente sombra, en lugar del perseguidor.** No persiguen y no alcanzan: se
  quedan en los marcos de las puertas y en las esquinas de los bloques, se
  asoman, y se van si les das con la luz o si te acercás. El cuerpo es casi
  negro y lo único que brilla es una barra fina a la altura de los ojos, que se
  ve a oscuras sin que nadie la alumbre.
  - **Tardan medio segundo en irse cuando las alumbrás.** Ese medio segundo es
    todo el efecto: es el tiempo justo para que te dé tiempo a verla y no a
    convencerte de que la viste.
  - **Si te acercás, se van antes de que llegues**, sin aviso. Nunca se puede
    comprobar que había algo.
  - **Y se van solas al rato.** Sin esto salían una vez y se quedaban para
    siempre —medido: tres apariciones en dos minutos enteros— y una sombra que
    no se va deja de ser una sombra, pasa a ser un mueble. Con un plazo de 7 a
    17 s salen 23 veces en los mismos dos minutos, de 7,5 a 16 m, y girando
    despacio tenés una en el campo de visión la mitad del tiempo.
  - **Se asoman de verdad**: con el cuerpo escondido detrás del borde salen 58
    cm hacia adelante. Asomarse e irse son el mismo gesto al derecho y al
    revés, así que no hace falta ninguna transparencia, que un trazador de
    caminos no tiene.
  - **Se inclinan**, 24 cm de torso por delante de los pies. Una caja alineada
    a los ejes no puede girar, así que la inclinación es un escalón entre las
    tres cajas y nada más.
- **Sólo nacen donde el edificio tiene un borde del que asomarse.** Los apunta
  `buildWindow` al construir la geometría —46 marcos de puerta y 56 esquinas de
  bloque en una ventana— así que no hay forma de que aparezca una de pie en
  mitad del salón.
- **Un roce situado cuando aparece una**, con el audio situado de la versión
  anterior. Es lo que te hace girar la cabeza sin estar seguro de por qué.
- **Algo que hacer: encender la planta.** Cada sala con lámpara tiene una llave
  en la pared, con su placa y su piloto. Pulsás con `E` cuando estás delante;
  seis salas encendidas y se acabó. Las llaves salen del hash igual que todo lo
  demás, así que la que pulsaste sigue donde estaba al volver.
- **Relieve en las paredes y el suelo**: juntas, zócalo y una veta de ruido de
  valor. Se dibuja en el albedo y no en la geometría, así que no cuesta ni una
  caja más. Las juntas llevan el tamaño del píxel en la cuenta: una junta de
  dos centímetros vista desde diez metros es más fina que un píxel, y dibujarla
  igual la deja punteada.

### Cambiado
- **Ya no hay forma de perder.** Lo que tensa el edificio no es el riesgo, es
  no poder comprobar lo que viste. El objetivo (encender seis salas) es ahora
  todo el bucle.
- El modo pasa de «Explorar / Te caza» a «Solo / Con sombras», y arranca con
  sombras.

### Arreglado
- **La imagen no acumulaba con una presencia delante.** Se tiraba lo acumulado
  en cada fotograma por el hecho de que *hubiera* una, no de que se *moviera*.
  Una asomada del todo y quieta es geometría estática. Medido quieto ocho
  segundos: **7 muestras antes, 190 después**. Todo el juego se veía a través
  del ruido.

### Quitado
- `salas/hunter.js`. Lo sustituye `salas/shades.js` entero.

## [0.20.0] - 2026-12-30

### Añadido
- **Sonido situado en el `Mixer`**, que es donde faltaba: `listener()` pone los
  oídos en el mundo y `play()` acepta `position`. Una voz situada se oye del
  lado del que viene y se apaga con la distancia sola, con un modelo inverso
  —física— en vez de una curva de volumen escrita a mano. Sin `position` todo
  suena como antes, en el centro.
- **Los pasos de la figura se oyen de dónde viene.** Había escrito en el código
  que decir dónde está «sería quitar el juego». Estaba equivocado: un paso que
  sólo dice *cuánto falta* y no *de dónde* no deja ninguna jugada. Oírla cerca
  sin saber para qué lado correr no es tensión, es una moneda al aire.
- **Cuando se rinde, se va.** Antes se quedaba clavada, y quedarse quieta es
  silencio — el silencio no se distingue de «sigue ahí». Ahora se la oye
  alejarse, y eso enseña la regla entera sin una línea de texto. Si volvés a
  alumbrar, cancela la retirada.

### Arreglado
- `Mixer.resume()` sobre un `OfflineAudioContext`: un contexto que se renderiza
  a un búfer no tiene a quién pedirle permiso. Que el mezclador funcione sobre
  uno es lo que permite **medir** el audio en una prueba en vez de afirmar de
  oído que suena a la izquierda.

## [0.19.0] - 2026-12-30

### Cambiado
- **Cada mitad de la pantalla es su propio stick**, y el centro queda donde
  pongas el dedo. Un disco clavado en una esquina hay que encontrarlo antes de
  moverse, y en un juego a oscuras eso es mirarte el pulgar en vez de mirar la
  sala. La izquierda camina, la derecha mira.
- **Dos toques y arrastrás: corrés.** En un teléfono no hay ninguna tecla que
  apretar a la vez, así que el aviso tiene que ser el gesto. Medido: 2,12 m
  caminando contra 4,42 m corriendo en el mismo rato.
- **La cacería arranca encendida.** Estuvo tres rondas apagada detrás del
  engranaje, en un desplegable, y las tres veces el informe fue «nunca
  apareció». En un teléfono nadie abre un panel de ajustes a buscar un modo
  que no sabe que existe: un juego que hay que encender es una opción, no un
  juego. Se apaga en Ajustes → Modo → Explorar.
- **Las bengalas son más grandes y alumbran ocho veces más.** Una bengala es
  un emisor de área y su tamaño decide dos cosas a la vez: lo que alumbra y lo
  ruidosa que es. A diez centímetros la estimación de luz directa es casi un
  rayo apuntando a un punto, y la imagen salía con más ruido que dibujo. Eso
  es lo que se veía como borrón — **no era desenfoque, era ruido tapado por el
  filtro**. A veintiséis centímetros el ruido pasa de 1,58 veces el brillo a
  0,17, sin tocar el filtro.

## [0.18.0] - 2026-12-30

### Arreglado
- **La figura seguía sin aparecer**, y esta vez no era navegación sino tres
  números y un bug. Caminaba a 1,55 m/s contra tus 2,6: si estabas explorando
  no te alcanzaba nunca. Nacía a 19-28 m, que a oscuras es fuera del alcance
  del haz, fuera del alcance de los pasos y a medio minuto de camino. Y no
  brillaba, así que tampoco se la veía venir. Ahora nace a 13-22 m, camina a
  2,3 y se lee como una forma pálida en el fondo.
- **«Se movió» no significaba haberse movido.** Apuntando justo a un eje, el
  paso del otro es cero, y preguntar si cabe en `pos.z + 0` es preguntar por
  donde ya está, que está libre: sumaba cero y se daba por movida. Quedaba
  congelada contra una pared diciendo que caminaba, sin acumular paciencia y
  sin replanificar nunca. Ahora se mide por haberse movido, y si no pudo, da
  un paso perpendicular para rodear.
- **Había dos `get traceSize()` en el mismo objeto.** JavaScript acepta la
  clave repetida sin decir nada y gana la última, así que lo que medía con eso
  leía `undefined` y afirmaba cero sobre cero. Es lo que me hizo recortar una
  prueba de la figura en 0.16.0.

### Añadido
- Prueba del **modo entero en la página**, no del módulo suelto: si te quedás
  quieto alumbrando, te alcanza. Es la que faltaba — cada pieza estaba probada
  y el conjunto no llegaba, y por eso «nunca apareció» sobrevivió dos rondas.
- Prueba de que **se la ve a oscuras** sin apuntarle con nada.

## [0.17.0] - 2026-12-30

### Arreglado
- **La figura nunca aparecía.** Caminaba derecho hacia donde te oyó y resbalaba
  contra lo que chocara, que alcanza para rodear una esquina y no para cruzar
  una puerta: para pasar una puerta casi siempre hay que alejarse primero del
  objetivo. Medido antes de tocar nada: de cuarenta persecuciones con la luz
  encendida noventa segundos seguidos llegaban **cero**, y doce no se movían
  del sitio. Ahora llegan 43 de 53, con una mediana de 23 s.
- **El borde de la ventana la dejaba encerrada afuera.** La pared que cierra lo
  que está cargado está ahí para que no se vea el vacío, y no tiene puerta
  porque no es nada. Quien camina ahora la cruza; quien mira la sigue viendo.
- **Nacía dentro de un prop.** El generador pone bloques de hasta metro y medio
  en algunas salas, y el centro de una celda a veces es exactamente ese bloque.
  Nacer y caminar preguntaban cosas distintas; ahora preguntan la misma.
- El alcance del oído sube de 34 a 48 m.

### Añadido
- `salas/pathfind.js`: cómo se va de una sala a otra. No mira ni una caja — sale
  de las mismas dos preguntas con las que el edificio se construye a sí mismo:
  dos celdas vecinas están abiertas si son la misma sala, y si no, si hay
  puerta. Por eso funciona igual dentro de lo que está cargado que fuera, que
  es justo donde la figura pasa media persecución.

## [0.16.0] - 2026-12-29

### Añadido
- **Modo «Te caza»** en Las Salas, en el panel de ajustes. Algo que no te ve
  pero oye la luz: cada vez que encendés algo sabe desde dónde salió y va para
  allá. Con eso alumbrar deja de ser gratis y pasa a ser una decisión, que es
  lo único que le faltaba al edificio a oscuras para ser un juego.
- `salas/hunter.js`: la lógica, aparte y probada sin navegador. Lo que oye no
  es exacto — el error crece con la distancia (0,16 m a 3 m contra 1,66 m a
  30 m), así que un pulso de cerca la trae encima y uno lejano sólo le da un
  rumbo. Esa diferencia es lo que hace que convenga alumbrar lejos y rápido en
  vez de poco y a menudo.
- **Las bengalas son señuelos.** Una bengala encendida sigue sonando donde
  está, no donde estás: tirala lejos y se va para allá. Es la única forma que
  hay de mentirle, y sale gratis de la regla, no de un caso especial.
- **Pasos.** No dicen dónde está —decirlo sería quitar el juego— pero suenan
  más fuerte y más a menudo cuanto más cerca. Es medio segundo de ruido con
  una envolvente, generado en el momento: lo que lo hace sonar a paso y no a
  pitido es que el tono cae de 96 a 42 Hz mientras suena.
- La figura va por **uniformes y no por la escena**: tres cajas, un test de
  caja más por rayo. Meterla en la textura obligaría a rehacer textura,
  rejilla y empaquetado cada fotograma para mover tres cajas.

## [0.15.0] - 2026-12-29

### Rendimiento
- **Ruleta rusa en el trazador.** Hasta ahora todos los caminos vivían los
  mismos rebotes, y eso reparte el trabajo al revés de como aporta: un rayo que
  ya perdió el 90 % de lo que traía en tres paredes oscuras cuesta un rebote
  entero igual que el primero y suma casi nada. Ahora se matan al azar con
  probabilidad 1−q y se multiplica por 1/q a los que sobreviven: la esperanza
  no cambia, así que la imagen a la que converge es exactamente la misma.
  **20 % más de fotogramas con el mismo ruido a los mismos segundos**, y el
  brillo converge a 0,08 % del valor sin ruleta — medido, no declarado.
- El rebote desde el que entra salió de medir y no de elegir: entrando en el 1
  va un 41 % más rápido pero la imagen queda un 10 % más ruidosa a igualdad de
  tiempo, que ya no es gratis sino cambiar calidad por velocidad.

## [0.14.0] - 2026-12-29

### Añadido
- **La ráfaga**: clic central, `Q` o el botón RÁFAGA sueltan ocho chispas que
  salen del ojo, viajan, rebotan en lo que encuentran y se apagan. Cada una es
  una luz de verdad, así que lo que se ve no es el dibujo de un rayo sino la
  pared iluminada por él mientras pasa — y una chispa que se cuela por una
  puerta alumbra la sala de al lado, que no sabe nada de chispas.
- `salas/photons.js`: el sistema, aparte y probado sin navegador. Las chispas
  van como luces y no como geometría a propósito: una luz son tres uniformes
  que se escriben gratis cada fotograma, y meterlas en la escena obligaría a
  rehacer textura, rejilla y empaquetado en cada uno — 4,5 ms en un teléfono,
  un cuarto del presupuesto a 60 por segundo, para mover ocho cajitas.
- **El tope de resolución automática se aprende y se puede simular**: la regla
  de subir y bajar salió del bucle de dibujo a `salas/autoScale.js`, que es una
  función pura. Enterrada en un closure no había forma de probar que no
  oscilara, y oscilar es su único modo de fallo serio.

### Rendimiento
- **El rayo de sombra salió de dentro del bucle de luces.** El comentario decía
  que había uno por muestra y no uno por lámpara, y en una lane suelta es
  cierto; en una GPU los píxeles de un mismo grupo eligen luces distintas, así
  que el cuerpo del bucle se ejecuta en todos los índices que alguno pidió. Con
  dos luces no se nota; con ocho, el fotograma se cae por un precipicio.
  Medido, con una ráfaga viva: **0,80 a 1,50 fotogramas por segundo**. La
  elección se queda dentro del bucle y el rayo se tira una sola vez, después.
- **El automático no reacciona a una ráfaga.** Cuesta lo mismo que encender las
  lámparas (1,48 contra 1,57 aquí) pero dura dos segundos y medio: bajar la
  resolución por eso es tardar otros cinco en devolverla.

### Arreglado
- **Una chispa alumbraba sólo hacia abajo.** El muestreo de luces de esta demo
  estaba escrito para paneles de techo y lleva el coseno del eje Y metido a
  mano; una fuente puntual que hereda esa regla deja media sala a oscuras con
  una luz flotando en medio, que parece una decisión artística y no un fallo.
  Las chispas se muestrean ahora en sus tres ejes y emiten en redondo.
- **El quitarruidos se comía las chispas.** El halo se sumaba dentro del
  trazador, y el filtro —que se guía por normales y profundidad— ve una pared
  lisa, decide que todos esos píxeles son el mismo píxel y reparte el núcleo
  por la pared entera. Repartir no es un fallo suyo: es su trabajo. Lo que no
  tiene ruido no pasa por él, así que el halo se dibuja ahora después, en el
  pase de presentación, recortado por la profundidad de la guía para que una
  chispa detrás de una pared no se vea a través de ella.
- **El nombre de la tarjeta gráfica fallaba en teléfonos reales.** Un Samsung
  informa `ANGLE ((Samsung Xclipse 540) on Vulkan 1.3.304)` dentro de otro
  `ANGLE (...)`, y el fabricante lleva una coma en medio del nombre. El
  recortador desenvolvía una sola capa y partía por comas.
- **La banda muerta de la resolución automática era demasiado permisiva**: 36
  fotogramas por segundo caían dentro, así que subía hasta el tope y se
  quedaba ahí. Simulado contra un modelo del teléfono que lo destapó, ahora
  acaba en 600p a 54 en vez de 900p a 36.

## [0.13.0] - 2026-12-29

### Arreglado
- **El contador de FPS no podía bajar de 20.** Sumaba el `dt` que el motor
  acota a 0,05 s para que un parón no atraviese paredes, así que diez
  fotogramas de medio segundo sumaban 0,5 y se informaban como 20 por segundo.
  Todas las cifras de rendimiento que este repositorio había anotado desde que
  existe Las Salas eran ese tope, no la máquina. Ahora mide por reloj de pared:
  sobre el rasterizador por software de aquí son 7, no 20.
- **Lo que costaba un fotograma dependía de la densidad de la pantalla.** La
  resolución de trazado era un porcentaje del búfer del lienzo, y ese búfer ya
  viene multiplicado por el `devicePixelRatio`: el mismo "50 %" eran 84 mil
  píxeles en una ventana chica y 1,44 millones en una retina a pantalla
  completa. Ahora se pide una altura en píxeles de verdad.
- **El panel de ajustes se salía de la pantalla.** La columna del valor impreso
  tenía 34 px, buena para "100" y para nada más; cada deslizador que pasó a
  imprimir palabras se iba por el borde derecho sin que nada lo indicara.

### Añadido
- **Resolución automática**, y por defecto: mide los fotogramas y mueve la
  resolución de trazado, con una banda muerta ancha entre subir y bajar para
  que no oscile. No hay forma de saber desde el código qué GPU hay debajo.
- **El panel dice qué está dibujando**: la GPU, o el rasterizador por software
  al que el navegador cayó sin avisar, en naranja cuando es lo segundo.
  `describeRenderer()` y `shortRendererName()` en el motor, `app.renderer`.
- Menos rebotes mientras la cámara se mueve: moviéndote la imagen es una
  muestra sola con el denoiser a tope, y la luz indirecta de un cuarto rebote
  no se ve. Al parar vuelven todos.
- `slider().refresh()`, para cuando lo que imprime `format` cambia por fuera
  sin que se mueva el deslizador.

## [0.12.0] - 2026-12-29

### Añadido
- **La linterna es un fogonazo**: dura lo que la tengas apretada (clic
  izquierdo, `Espacio`, o el botón LUZ). Quieto y apretando, la imagen converge
  — aguantar el botón es una exposición larga. En los ajustes se puede volver a
  dejarla siempre dada.
- **Bengalas**: clic derecho, `E` o el botón BENGALA dispara un rayo y donde
  choca se queda clavada una brasa que sigue alumbrando aunque te vayas. Diez
  como mucho, porque cada una es una caja y una luz del presupuesto del shader.
  Son lo único del edificio que no sale del hash, así que viven en una lista
  aparte y se vuelven a meter en cada ventana: fuera de ella no se construyen
  pero no se pierden, y al volver están en las mismas coordenadas bit a bit.
- `TouchPad.pad()` acepta `touchOnly`, que esconde un pad de botones donde el
  puntero no es un dedo, igual que ya hacían los sticks.

### Arreglado
- **Un reinicio del acumulado no tiraba la imagen vieja.** `resetAccumulation()`
  ponía el contador a cero pero no vaciaba el búfer, y con `MIN_BLEND` el primer
  fotograma solo reemplazaba el 15 %. Como una media 1/n no olvida nunca, ese
  85 % se quedaba dentro para siempre: tras soltar la linterna quedaba el 7,6 %
  del fogonazo encendido en una sala a oscuras, y lo mismo pasaba al cambiar
  cualquier ajuste. Ahora el primer fotograma tras un reinicio reemplaza el
  búfer entero.

### Cambiado
- La prueba de que promediar quita ruido medía con 16 muestras pidiendo 2,5×,
  razonando 1/√n. Eso vale para el ruido pero no para esta métrica: la
  diferencia media entre vecinos incluye el dibujo, que no se promedia nunca, y
  el cociente tiende a (ruido + señal) / señal, no a √n. Con 16 muestras el
  techo ronda 1,8×. Se mide con 48.

## [0.11.0] - 2026-12-29

El edificio se apaga y aparece una linterna. Y el trazador aprende a gastar
menos rayos y a limpiar los pocos que le quedan.

### Añadido
- **Tope de muestras**, de 1 a sin tope. Sin tope es lo de siempre: quedarse
  quieto converge para siempre. En 1, cada fotograma es una muestra nueva y se
  ve lo que de verdad sale de una sola. El ruido cae como 1/√n: 0,0119 con una,
  0,0062 con cuatro, 0,0031 sin tope.
- **El edificio está a oscuras y la luz la llevás vos.** Las lámparas del techo
  siguen en el plano pero no se construyen; la única luz es un cono que va con
  la cámara. Le viene bien al trazador por dos razones: una fuente puntual no
  tiene nada que sortear, así que la luz directa sale con un rayo y casi sin
  ruido; y con todo apagado, lo que se ve fuera del haz es **sólo** luz que
  rebotó — apuntá a una pared roja y la sala se tiñe de rojo. La lámpara va un
  poco por debajo y al costado del ojo, porque justo en el ojo no se ve ni una
  sombra. La caída es cuadrática pero no por debajo de metro y medio: una
  linterna tiene reflector y bombilla, y una fuente puntual ideal quemaba el
  haz a blanco al arrimarse a una pared. Las lámparas se vuelven a encender
  desde los ajustes.
- **El peso de color del denoiser ahora es relativo al brillo local.** El ruido
  de un trazador es proporcional a la señal, así que un umbral fijo es flojo
  donde hay luz y durísimo donde está oscuro — al revés de lo que hace falta.
  Con una linterna en un edificio apagado eso es casi toda la pantalla: los
  rincones seguían granulados a cien muestras mientras la pared iluminada ya
  estaba limpia.
- **Denoiser à-trous guiado por normal y profundidad.** Hace que una muestra
  parezca treinta: dentro de una superficie la variación entre vecinos cae
  **78×** (0,0806 → 0,0010), y en un borde geométrico el salto de color
  sobrevive (0,0904 → 0,0611). Las dos cifras juntas son la prueba: la primera
  sola la pasaría cualquier desenfoque. Tres pasadas de 5×5 con las tomas a 1,
  2 y 4 píxeles — 75 lecturas para el alcance de un 17×17. La guía la llena el
  trazador con un rayo primario y, con la cámara quieta, no se redibuja.
  Cuesta un 28 % de los fotogramas en movimiento y un 13 % parado, y su fuerza
  baja sola según se acumulan muestras.

### Arreglado
- **Apuntar la linterna a un espejo dejaba la sala entera negra** (0,0000055 de
  brillo medio). Un espejo perfecto no dispersa nada, así que con el haz encima
  no había ni una superficie con luz directa, y el camino que sí la lleva
  —linterna, espejo, pared— tiene un espejo en medio, que es lo que el muestreo
  directo no puede recorrer. Ahora la linterna se refleja junto con el rayo:
  un espejo pone una lámpara virtual detrás del cristal, y lo que se ve en el
  espejo lo ilumina esa. Mientras no haya pasado nada que no sea un espejo la
  línea de vuelta es el propio camino del rayo, así que es exacta y además
  gratis. Más un 5 % de dispersión en el cristal, para que el haz deje marca al
  llegar. De 0,0000055 a 0,0787.
- **El tope de muestras no topaba nada por debajo de 6.** `MIN_BLEND` dejaba la
  mezcla en 0,15 pasara lo que pasara, así que pedir 1 muestra y pedir 4 daban
  exactamente la misma imagen.

### Cambiado
- **Luz directa por muestreo de importancia, en dos programas.** Los rayos de
  sombra eran cuatro quintas partes del fotograma (7 lámparas 335 ms, 1 sola
  103 ms). Ahora se muestrea una lámpara elegida en proporción a lo que puede
  aportar y se divide por esa probabilidad, lo que converge exactamente a lo
  mismo que probarlas todas: el brillo coincide al 0,2 %. Medido a igual tiempo
  de reloj una muestra y todas empatan, así que no hay una respuesta mejor sino
  dos situaciones: moviéndote **16,8 fps contra 8,7**, y quieto **1,07× menos
  ruido** a igual tiempo. Son dos programas compilados y no un bucle acotado
  por un uniform, porque ese bucle no se salta el trabajo: pedir una muestra
  dentro de uno escrito para cuatro costaba lo que cuestan cuatro.
- **El build parsea el bundle que escribe.** Tres veces en este proyecto una
  comilla invertida dentro de un shader cerró su literal de plantilla antes de
  tiempo: cada módulo pasaba `node --check` por separado, el build quedaba
  contento y la página moría al cargar. Ahora el bundle pasa por `vm.Script`
  antes de escribirse.

## [0.10.0] - 2026-12-29

Un mundo 3D que no rasteriza nada.

### Añadido
- **Las Salas** (`salas.html`) — un complejo de habitaciones recorrible en
  primera persona, renderizado entero por un **path tracer** en el fragment
  shader. Por cada píxel se lanza un rayo desde el ojo y se sigue rebotando
  hasta seis veces, con muestreo directo de las lámparas (que son rectángulos,
  no puntos). De ahí salen solas las sombras suaves, el color que rebota de una
  pared a otra, la oclusión ambiental y los reflejos del espejo. El resultado se
  promedia en un búfer de coma flotante fotograma tras fotograma: quedarse
  quieto converge a una imagen limpia, moverse muestra la basta.
- **`components/render/RenderTarget`** — dibujar fuera de pantalla y poder leer
  lo dibujado. Pide float, cae a medio float y por último a bytes, y dice cuál
  consiguió: acumular en 8 bits no converge, se bandea.
- **`components/render/ScreenPass`** y `dataTexture` — un fragment shader sobre
  cada píxel, con los uniformes descubiertos del programa enlazado en vez de
  declarados dos veces, y una forma de mandarle a la GPU más datos de los que
  caben en uniformes.
- **`components/controls/FirstPerson`** — caminar desde dentro: captura del
  ratón, cabeceo recortado antes de la vertical, movimiento normalizado antes de
  escalar (dos teclas no pueden correr más que una) y colisión eje a eje, que es
  lo que hace que te deslices por una pared en vez de quedarte pegado.
- **`TouchPad.stick()`** — un stick analógico. El knob sigue al dedo hasta el
  borde y no más allá, captura el puntero (deslizarse fuera del disco sigue
  dirigiendo en vez de caer a cero a mitad de giro) y tiene zona muerta. Las
  Salas usa dos: el izquierdo camina, el derecho mira. Solo aparecen donde el
  puntero es un dedo.
- **`FirstPerson.turn(dYaw, dPitch)`** — girar en grados y no en píxeles de
  ratón imaginarios, que es lo que un stick produce.
- **`components/audio/wavUrl`** se publica también desde el barrel del audio.

- **Rejilla de aceleración** (`salas/grid.js`) — antes cada rayo probaba las 59
  cajas, para el rayo primario y otra vez por cada rayo de sombra en cada
  rebote. Ahora el mundo está partido en celdas y el rayo las recorre con un
  DDA, probando solo lo que hay en la celda en la que está y parando en cuanto
  el impacto más cercano cae dentro de ella. Las cajas que cubren casi todo el
  plano —el suelo y el techo— se sacan a una lista aparte que se prueba una vez
  por rayo y no una por celda cruzada. **398 → 67 cajas probadas por píxel,
  5,9× menos**; 8×8 celdas resultó ser el óptimo medido. Se puede apagar desde
  los ajustes, porque una mejora que no se puede desactivar es una mejora que
  hay que creerse.
- **Vista de coste** en el selector de vistas: cuántas cajas costó cada píxel.
- **El edificio no se acaba.** No hay plano: hay una función del lugar a lo que
  hay ahí, y el trazador tiene una ventana de 7×7 celdas (unos 45 m, 230-300
  cajas) alrededor del jugador que se reconstruye al cruzar a otra celda, en
  0,4-1,7 ms. Ir a 27 km del origen y volver devuelve el mismo edificio hasta el
  color de las paredes. La regla que lo hace posible: nada se decide mirando al
  vecino — la retícula es `i × CELL + jitter(i)`, evaluable en tiempo constante;
  las salas se reparten dentro de bloques de 2×2, así que una sala fusionada
  nunca cruza un bloque; y las puertas se hashean por pared, así que las dos
  celdas coinciden sin hablarse. Un 62 % de puertas deja el 97-99 % de las
  celdas alcanzables desde el origen.
- **Rejilla de 8×8 a 16×16** y topes del shader a 20 cajas por celda y 32 pasos:
  la ventana ocupa el triple de área que el plano fijo anterior, así que las
  celdas de 8×8 habían crecido a 5,6 m y guardaban nueve cajas cada una. Con
  290 cajas la rejilla recorta **9,8×** las cajas probadas por rayo (eran 5,9×
  con 59 cajas): cuanto más grande el edificio, más gana.
- **Plano generado sobre una retícula irregular.** Columnas y filas de anchos
  distintos, y salas que ocupan varias celdas: galerías largas, gabinetes
  cuadrados, salas en L, cada una con su altura de techo. Un plano típico son 8
  a 11 salas de 4×6 a 16×13 metros, con techos de 2,7 a 4,6 m y tres sin
  lámpara. Las puertas son un árbol de expansión sobre las salas más unos
  bucles. Subir el presupuesto de cajas de 96 a 176 solo es asumible gracias a
  la rejilla: un rayo prueba las pocas cajas de las celdas que cruza, así que el
  total dejó de ser lo que paga cada rayo.

### Corregido
- **Los modos de depuración 5 y 6 no hacían lo que decía su etiqueta.** El
  bloque que atiende las vistas de un solo impacto los capturaba antes de
  trazar el camino completo, así que «sin acumular» mostraba luz directa y la
  vista de coste medía un rayo en vez de todo el camino. Las dos cosas se veían
  plausibles y ninguna era lo anunciado.
- **El jugador nacía dentro de un armario.** El spawn pedía una sala con luz y
  se ponía en su centro, que es exactamente donde está el mueble cuando la sala
  tiene uno: sellado dentro de una caja, sin poder dar un paso. Ahora pide una
  sala con luz **y vacía**.
- **Una sala a caballo del borde de la ventana se reordenaba.** Recogía sus
  celdas según la ventana pasaba por encima, así que vista desde dos ventanas
  distintas tenía distinta "celda más grande" y su lámpara colgaba en otro
  sitio. El edificio cambiaba a tus espaldas mientras caminabas. Una sala tiene
  que ser función de su identidad y de nada más.
- **Las lámparas de las salas en L colgaban fuera de la sala.** El centro de la
  caja envolvente de una L cae en la muesca, que es la sala de al lado o un
  muro. Ahora cuelgan del centro de la celda más grande de la sala, que sí está
  dentro. Y se empieza en una sala **con** luz: la primera versión elegía la más
  cercana al origen, que resultó ser una sin lámpara y con una sola puerta, así
  que la demo abría en negro.
- **Girar la cámara emborronaba la imagen entera.** La mezcla temporal se fijaba
  en un tercio siempre que hubiera movimiento, y eso trata igual dos cosas que
  no lo son: un paso desplaza una pared de cuatro metros un grado o dos, un
  golpe de ratón gira la vista treinta. Promediar tres fotogramas es invisible
  en el primer caso y una estela en el segundo. Ahora la mezcla sigue cuánto se
  movió la **imagen**, así que un giro rápido descarta la historia y vuelve
  nítido. Hay además un deslizador de suavizado, y en 0 no reaprovecha nada.
- **El escáner de nombres duplicados del build leía GLSL como JavaScript.** Un
  `const float EPS = 0.002;` en columna 0 dentro de un template literal parece
  una declaración de nivel superior llamada `float`, y el build se negaba a
  generar la página por un choque que no existía. Ahora enmascara cadenas,
  literales de plantilla y comentarios antes de escanear. Los shaders anteriores
  solo se libraban por estar indentados.

## [0.9.0] - 2026-10-11

Un segundo juego, y las dos piezas del framework que hacían falta para hacerlo.

### Añadido
- **El Muro** (`muro.html`) — un rompeladrillos completo: menú, partida,
  resultado, niveles generados, puntuación, vidas y mejor marca de la sesión.
  Está aquí porque es de una forma distinta a El Bosque: sin hoja de sprites,
  sin cámara que siga a nadie y sin mapa de casillas, usa en cambio las partes
  que un juego cenital de recoger cosas no toca. El rebote es `collide` contra
  el contorno real de cada ladrillo y `reflect`; la pala sigue al puntero con
  `camera.screenToWorld`; los seis sonidos pasan por `app.audio` con el tono
  variado por `rate`. Las reglas (`muro/level.js`) son puras y deterministas:
  el mismo nivel es el mismo muro siempre.
- **`components/audio/wavUrl`** — el sintetizador de WAV que vivía dentro de
  `game/art.js`, movido a la capa de audio, que es de quien era el trabajo. El
  Bosque lo importa ahora en vez de llevar su propia copia de la cabecera RIFF.
- **`app.off(evento, handler)`** — se podía suscribir a los eventos de `App` y
  no desuscribirse. Es una fuga con retardo: una escena que escucha "resize"
  sigue redimensionando un mundo que ya no es suyo tres cambios de escena
  después.

### Cambiado
- `app.watchResize()` y `app.toggleFullscreen()` pasan de no usarlos nadie
  (0 y 1 de 16 páginas) a tener una página que los usa de verdad. El Muro va a
  pantalla completa, sigue la caja CSS a la densidad del dispositivo y ajusta
  el zoom de la cámara para que el campo entero entre en cualquier proporción
  de ventana.

## [0.8.0] - 2026-08-07

La capa de audio pasa a ser una capa.

### Añadido
- **`components/audio/Mixer`**, y `app.audio` en todo `App`. `Assets` ya cargaba
  un WAV y lo decodificaba; reproducirlo eran doce líneas de Web Audio que cada
  juego escribía por su cuenta — y dos lo hacían, idénticas, en
  `game/forestScene.js` y `assets/assetsDemo.js`. Ninguna de las dos copias sabía
  bajar el volumen, silenciar, parar un sonido empezado ni dejar de crear voces
  cuando ya había cien.

  ```js
  app.audio.play(buffer, { volume: 0.3, rate: 1.4, loop: false });
  voz.stop(0.5);                // se desvanece
  app.audio.setVolume(0.2);
  app.audio.setMuted(true);
  app.audio.stopAll();
  ```

  Construirlo no cuesta nada: no crea ningún `AudioContext` hasta que algo suena.

### Cambiado
- **Un solo contexto de audio por página.** Antes `Assets` creaba uno para
  decodificar y `EngineSound` otro para sintetizar, así que una página podía
  acabar con dos y un volumen maestro que no llegaba a ninguno. Los dos reciben
  ahora el mixer: `new Assets({ audio })` decodifica en su contexto y
  `new EngineSound({ mixer })` cuelga de su ganancia maestra. Ambos siguen
  funcionando sin mixer, exactamente como antes.
- `game/forestScene.js` y `assets/assetsDemo.js` pierden sus copias del mismo
  fragmento; `vehicles/dynoDemo.js` pasa su motor por el mixer.

### Corregido
- **El tope de voces no topaba nada.** Se quitaba la voz más vieja del registro
  en `onended`, que llega un turno después, así que cuarenta disparos en un
  mismo frame pasaban de largo el límite mientras los `onended` seguían en cola.
  Ahora se descuenta al pararla.
- **Un volumen puesto antes del primer clic se perdía.** `resume()` es asíncrono
  y `context.state` pasa a `"running"` antes de que el hilo de audio produzca;
  una rampa de ganancia programada en esa ventana no llega nunca. El mixer marca
  el momento real de arranque, hasta entonces aplica el volumen de golpe (no hay
  nada audible, así que no hay chasquido que evitar) y lo vuelve a aplicar
  cuando el `resume` aterriza.

## [0.7.0] - 2026-08-07

`drive3d` deja de ser una versión recortada de la batalla y pasa a ser la
batalla, vista desde detrás del casco.

### Añadido
- **`Camera3D.rayFromScreen(clientX, clientY, canvas)`** — la inversa de
  `project`. `project` dice dónde cae un punto del mundo en pantalla; esta dice
  qué hay bajo un píxel. Sin ella, apuntar con el ratón en 3D no tenía forma de
  existir.

### Cambiado (las dos cámaras hablan el mismo idioma)
`Camera` y `Camera3D` tenían **una dirección cada una**: la 2D solo sabía ir de
pantalla a mundo, la 3D solo de mundo a pantalla. Y las dos con convenciones de
píxel distintas — la 2D restaba el `getBoundingClientRect` por dentro, la 3D
esperaba píxeles ya relativos al canvas. Dos cámaras, dos idiomas para el mismo
trabajo, y un desfase del margen entero que solo se nota apuntando.

Ahora las dos tienen el mismo par, con los mismos argumentos:

- **`camera.project(punto, canvas)`** — mundo → píxeles del canvas. Nueva en la
  cámara 2D.
- **`camera.screenToWorld(clientX, clientY, canvas)`** — píxeles de cliente →
  mundo. Nueva en la 3D, donde corta el rayo contra un plano horizontal
  (`{ height }`, por defecto el suelo). Reemplaza a `groundPoint`, que no llegó
  a publicarse.

La regla: **los píxeles que entran son de cliente** (lo que da un evento de
puntero, así que quien llama nunca resta un rect) y **los que salen son del
canvas** (lo que necesita un overlay en CSS). La conversión vive en un solo
sitio nuevo, **`components/render/screen.js`**, porque hay dos cámaras y una
sola respuesta correcta.

Lo único que las separa lo impone la geometría: en 3D `screenToWorld` devuelve
`null` si el píxel apunta al cielo, y `project` devuelve `null` para lo que
queda detrás de la cámara. Las dos versiones 2D nunca devuelven `null`.

### Cambiado (`drive3d`)
La demo se reescribió sobre el mismo paquete de juego que `controls/driveDemo.js`
en lugar de reimplementar una versión más pequeña. Lo que antes tenía: un tanque
fijo de 100 HP, blindaje plano de 95 mm en todas las caras, cinco enemigos y
munición por teclas 1-4. Lo que tiene ahora, todo compartido con la versión 2D:

- **Garaje de cuatro diseños** (`TANK_DESIGNS`), con sus cascos, vidas, cañones
  y manejo. El casco 3D es su contorno de colisión extruido con
  `prismGeometry`, así que las cuatro siluetas son las cuatro de verdad — el
  cazacarros tiene morro en cuña también aquí.
- **Blindaje por cara**: el rayo del proyectil (`raycastShape`) encuentra qué
  arista cruzó y `Armor.forHull` dice si era frontal, lateral o trasera. Un
  morro triangular golpeado de frente cuenta 30 mm como 90 y rebota.
- **Escuadrón aliado**: cinco tanques amigos con la misma `TankAI` que los
  enemigos, y sin fuego amigo. Flechas en el borde de la pantalla para los que
  quedan fuera de vista.
- **Auto-apuntado** (`AutoAim`) con sus cinco políticas y retícula 3D sobre el
  objetivo, y **fuego automático** que espera a que el cañón esté alineado y a
  tener línea de tiro.
- **Selector de munición** con AP/APCR/HEAT/HE y sus cifras reales de
  penetración y daño por cañón, más el panel de último impacto (cara, ángulo,
  blindaje efectivo, penetración).
- **Caja de cambios** automática o manual, con marcha y cuentavueltas.
- **Objetivo tipo rey de la colina**: la zona central, 30 s de control, disputa
  y decaimiento. Se dibuja como un aro en el suelo y no como un disco: un disco
  translúcido tapaba todo el primer plano cuando estabas dentro.
- **Minimapa** con los dos bandos, la zona y la cuña que la cámara ve.
- **Física real de cuerpos**: SAT contra el escenario y entre tanques, en vez
  de un test de cajas.
- **Apuntado con el ratón**, apoyado en `Camera3D.groundPoint`.

### Corregido
- El grupo de concurrencia de GitHub Pages usaba `cancel-in-progress: true`. El
  job `deploy` espera en el entorno `github-pages`, así que dos merges seguidos
  se cancelaban entre sí y no se publicaba ninguno.

## [0.6.0] - 2026-08-06

Raptor pasa a tener también render 3D, y las ocho demos existen en las dos
dimensionalidades.

### Añadido (La capa 3D)
- **`components/render3d/`** — `Mesh`, `Camera3D`, siete constructores de
  geometría y tres programas de shader. `Mesh` tiene a propósito la misma forma
  que `Shape` (`position`, `rotation`, `scale`, `setColor`, `draw(camera)`,
  `cullRadius`), así que el motor dibuja cualquiera de los dos sin saber cuál
  tiene y una escena puede mezclarlos.
- **`app.use3D()`** enciende el búfer de profundidad, el descarte de caras
  traseras y una cámara con posición y objetivo, y devuelve esa cámara.
  `RaptorEngine` gana `depthTest`, `backfaceCulling` y `setClearColor`, los tres
  apagados por defecto: en 2D el orden de dibujo *es* la profundidad y una forma
  no tiene interior.
- **Iluminación por fragmento**: una direccional, ambiente y un tinte de cielo
  hemisférico para que la cara en sombra no quede negra. Por fragmento y no por
  vértice porque en una esfera de pocos segmentos el sombreado por vértice
  muestra los triángulos como bandas. La matriz normal es la inversa traspuesta
  de la 3×3 superior: con una escala no uniforme, usar la modelo-vista tuerce las
  normales y la luz se desliza sobre la superficie.
- **Mallas de dos caras** (`setDoubleSided`): el descarte de caras traseras
  asume un sólido cerrado, y un billboard o una hoja son láminas con dos
  exteriores. El shader voltea la normal hacia quien mira, para que la cara de
  atrás no salga negra.
- **Texturas en 3D**: un tercer programa con UVs y `textureRepeat`, para vestir
  un sólido o repetir un suelo sin estirar una copia sobre cien metros.
- **`components/math/angles.js`** — `DEG_TO_RAD`, `wrapDegrees`, `clamp`. La
  conversión estaba escrita a mano en trece sitios.

### Añadido (Las ocho demos en 3D)
`shapes3d`, `editor3d`, `tanks3d`, `dyno3d`, `sprites3d`, `assets3d`, `drive3d`
y `bosque3d`. Lo interesante es lo que **no** hubo que reescribir:

- `tanks3d` y `drive3d` llaman a `resolveShot` del paquete 2D sin tocarlo: la
  balística es simulación, y a la simulación le da igual en cuántas dimensiones
  se dibuje.
- `dyno3d` usa el mismo `Engine` y el mismo `Gearbox` en modo mecánico.
- `bosque3d` importa `generateForest` y `moveWithCollision` de `game/forest.js`
  línea por línea — mismo mapa, misma colisión, mismas bellotas — y monta sus
  tres escenas con el mismo `SceneManager`.

### Corregido
- **Las tapas de cilindros, conos y prismas tenían el bobinado invertido** y el
  descarte de caras traseras se las comía: mirando un cilindro desde arriba se
  veía a través de él, hasta su interior. Vistas desde arriba, las coordenadas
  (x = cos θ, z = sen θ) recorren el círculo en **sentido horario**, así que la
  tapa que hay que invertir es la de arriba — lo contrario de lo que parece
  escrito. Se detectó mirando la pantalla, no razonándolo.

## [0.5.0] - 2026-08-06

Relevamiento del proyecto contra SOLID y clean code, y las optimizaciones que
salieron de él. Sin funcionalidad nueva: lo mismo, mejor hecho y más rápido.

### Rendimiento
- **La proyección se calcula una vez por frame, no una por forma.**
  `Shape.draw` construía una matriz de proyección para *cada* forma en *cada*
  frame —trabajo idéntico, mil cuatrocientas veces— más una matriz modelo-vista
  y tres arrays para los argumentos de translate/rotate/scale: unos siete mil
  objetos desechables por frame. Ahora la proyección se cachea por canvas y se
  rehace solo si cambia el aspecto, y las matrices salen de un buffer
  reutilizado (dibujar es síncrono y no reentrante, así que compartirlo es
  seguro). **Coste de CPU de la pasada de dibujo: 10,5 ms → 6,0 ms.**
- **Recorte por vista** (`app.culling = true`): no se dibuja lo que no puede
  estar en pantalla. En El Bosque son **57 de 1397** entidades. **Frame:
  51,9 ms → 25,3 ms, un 51% menos.** Apagado por defecto; el radio envuelve la
  forma y es generoso a propósito, porque esconder algo visible se nota como
  cosas que aparecen de golpe en el borde.

### Corregido
- **El campo de visión y la profundidad estaban definidos dos veces**, en
  `Shape.draw` y en `Camera.viewExtents`, y tenían que coincidir sin que nada lo
  dijera. Cambiar la profundidad de una forma desajustaba en silencio los
  límites de mapa de la cámara. Ahora son un solo sitio,
  `components/render/projection.js`.
- **Un canvas todavía sin maquetar** reporta tamaño cero, lo que hacía la
  relación de aspecto `NaN` y no dibujaba nada, sin ningún error que lo
  explicara. Ahora cae al tamaño del búfer.
- **`createWindow` abría un `alert()`** cuando no había WebGL y seguía adelante
  sin contexto, moviendo el fallo a un sitio menos obvio. Ahora lanza.

### Cambiado
- **`Assets` pasa de un `switch` sobre tipos a un registro** (abierto/cerrado):
  `Assets.register(kind, loader)` añade un tipo *y* su método de declaración sin
  tocar la clase. Los seis tipos que trae Raptor se registran por esa misma
  puerta — el resto del archivo no sabe cuáles son.
- **`RaptorEngine` es una clase**, como todo lo demás del framework. Era una
  función constructora con doce propiedades flecha, es decir doce closures por
  instancia en vez de métodos en el prototipo.
- **El generador aleatorio con semilla estaba copiado a mano en cinco
  archivos.** Ahora es `components/math/random.js`, con las mismas constantes,
  así que todos los mapas ya generados salen idénticos.
- **`Assets` ya no usa el truco `&& this`** para encadenar: era corto y no se
  entendía. Un `_declareAndReturn` con nombre en su lugar.

### Eliminado
- **Arte muerto en El Bosque**: una celda de la hoja (`SPARK`) que no se usaba
  en ninguna parte, y un segundo fotograma de bellota que el comentario decía
  animar pero nadie mostraba — ahora las bellotas sí pulsan entre los dos.
- **API especulativa** en `math/random.js` (`pick`, `chance`) que no llamaba
  nadie, y cuatro exports internos de `game/forest.js` que ningún módulo de
  fuera usaba.

## [0.4.0] - 2026-08-06

Paso 3 de los tres, y con él Raptor deja de ser un framework con demos: hay un
juego completo hecho con él.

### Añadido (Escenas)
- **`components/scenes/scene.js`** — `Scene`: una pantalla que se construye al
  entrar y se deshace al salir. Hasta ahora una página **era** un juego: una
  función de arranque, un mundo, y ninguna forma de ir de un menú a una partida
  y de ahí a un resultado.

  Lo que de verdad hace falta es el **deshacer**. Todo lo que una escena crea hay
  que quitarlo —entidades, callbacks por frame, atajos de teclado, nodos del
  DOM— y olvidarse de uno solo es una fuga que se nota tres cambios de escena
  más tarde, cuando el bucle viejo sigue moviendo a un jugador que ya no existe.
  Por eso `this.add`, `this.onUpdate`, `this.onKey`, `this.overlay` y
  `this.panel` **apuntan lo que hicieron** y salir lo revierte. Saltárselos y
  usar `app.onUpdate` sigue estando permitido, pero entonces la limpieza es
  tuya — que es el trato que conviene hacer a propósito y no por descuido.
- **`components/scenes/sceneManager.js`** — `SceneManager`: guarda las escenas y
  se mueve entre ellas. **Carga al entrar** (una escena declara sus assets en
  `preload()` y se cargan la primera vez que se entra, así el menú aparece al
  instante y el arte del nivel llega mientras el jugador lo lee), **funde**
  (un corte seco se lee como un fallo, y el fundido tapa además los frames en que
  la escena vieja ya no está y la nueva todavía no) y **no se pisa consigo
  mismo** (dos `go()` a la vez harían dos desmontajes y dos montajes
  entrelazados; el segundo espera).
- **`App`** gana `app.scenes` —creado en el primer uso, así quien no use escenas
  no paga nada— y las opciones de arranque `scenes` y `startScene`.
- **`RaptorEngine.removeUpdater`**, sin el cual una escena no puede
  desengancharse. El bucle itera ahora una copia de la lista, porque un updater
  puede añadir o quitar updaters — que es exactamente lo que pasa cuando uno de
  ellos cambia de escena.

### Añadido (El Bosque, un juego completo)
- **`bosque.html`** (fuente `game/`): **menú → partida → resultado**, con tres
  dificultades y mejor marca. Junta las bellotas antes de que se acabe el
  tiempo; los árboles no se cruzan. WASD o flechas, **P** pausa, **Esc** vuelve
  al menú, y en el móvil hay mandos en pantalla.

  Usa todo lo que hay en el framework: el cargador declara la hoja y los sonidos
  en el `preload` de la partida, los sprites y las capas dibujan el bosque (se
  camina *detrás* de las copas), el animador lleva el ciclo de andar, la cámara
  sigue al personaje con límites de mapa, y la entrada hace que un dedo y una
  tecla no puedan contradecirse. El arte y los sonidos se generan al arrancar y
  se sirven como `data:` URIs, así que la página sigue siendo un único archivo.
- **Colisión que se desliza** (`game/forest.js`): el choque se resuelve **un eje
  a la vez**. Probar los dos a la vez y deshacer los dos es la versión que sale
  primero, y es la razón por la que un personaje se *clava* en una pared en vez
  de deslizarse: empujar en diagonal contra un muro cancela también la
  componente que sí habría funcionado. El cuerpo del jugador es además más
  estrecho que su dibujo, porque una caja que calca al personaje se siente
  injusta — los hombros se enganchan en huecos por los que claramente apuntabas.

## [0.3.0] - 2026-08-06

Paso 2 de los tres: ya se puede declarar lo que un juego necesita, cargarlo con
una barra de progreso y empezar cuando está todo.

### Añadido (Carga de assets)
- **`components/assets/assets.js`** — `Assets`: manifiesto, carga y lectura de
  `texture`, `image`, `json`, `text`, `sound` (decodificado a `AudioBuffer`) y
  `font` (registrada en `document.fonts`). **El mismo nombre declara y lee**: con
  URL encola, sin URL busca, así las dos mitades de la vida de un asset se
  escriben igual. `add({ texture: {...}, json: {...} })` declara un manifiesto
  entero de golpe, y `put(clave, valor)` registra algo que ya tienes en la mano
  —un canvas que dibujaste— para que lo generado y lo cargado se lean igual.

  Lo que resuelve, que es donde un cargador duele de verdad:
  - **Un asset que falla no cuelga el juego**: cada tipo tiene ruta de error y
    tiempo máximo. Y `fetch` **no rechaza ante un 404** —llega como una respuesta
    correcta—, que es como un archivo que falta se convierte tres frames después
    en un `undefined is not an object`.
  - **La misma URL se carga una vez**: dos claves pueden apuntar al mismo archivo
    y se descarga, decodifica y sube a la GPU una sola vez.
  - **El progreso es honesto**: ni un `<img>` ni `decodeAudioData` dan un tamaño
    fiable, así que se cuenta en assets y no en bytes. Fingirlo es lo que produce
    barras atascadas en el 73%.
  - **La concurrencia está limitada** a 8: lanzar cuatrocientas peticiones de
    golpe es más lento, no más rápido.
  - **Leer mal se queja**: antes de cargar, con el tipo equivocado, con una clave
    inexistente o con una que falló, todas lanzan diciendo qué pasó, en vez de
    devolver `undefined` para que tropieces más adelante.
  - `tolerant: true` sigue adelante y deja los fallos en `assets.failed`, para lo
    que un juego puede perderse.
- **`components/ui/loadingScreen.js`** — `LoadingScreen`: la pantalla que tapa el
  canvas mientras llegan los assets. No usa ningún asset (una pantalla de carga
  hecha con una imagen no puede aparecer hasta que algo haya cargado) y **un
  fallo se ve**: se pone en rojo y dice cuál falló y por qué, porque una barra
  parada en el 73% sin explicación es el peor resultado posible.
- **`App.boot({ assets })`** — declara el manifiesto y `setup` no corre hasta que
  está todo dentro, de modo que `app.assets.texture("heroe")` es una lectura
  síncrona y no un `await` en cada punto del código. `app.assets` existe desde el
  principio aunque no se cargue nada. Nuevos eventos `progress` y `assetserror`,
  y opciones `assetPath`, `loadingTitle` y `tolerantAssets`.
- **Demo `assets.html`** (fuente `assets/assetsDemo.js`): le da la vuelta al
  cargador y pone el manifiesto en pantalla como una **tabla que se llena**, con
  estado, tipo y tiempo de cada asset, más una entrada apuntando a un archivo que
  no existe para que la ruta de fallo se vea en vez de contarse. Los assets se
  construyen al arrancar y se sirven como `data:` URIs —un PNG de verdad por un
  `<img>`, JSON de verdad por `fetch`, un WAV de verdad decodificado por Web
  Audio—, así que el camino asíncrono se ejercita entero y la página sigue siendo
  un único archivo. El mapa que se dibuja sale del JSON cargado, con la textura
  del PNG y el sonido del WAV.

### Corregido
- **El resolutor de exports del build no entendía `export { A as B };` local**
  (sin `from`). La cláusula se elimina del bundle, así que el nombre público
  apuntaba a nada y el build fallaba con un mensaje que no ayudaba
  (`ASSET_KIND → ASSET_KIND`). Ahora lo resuelve, y el nombre correcto llega a
  `dist/`.

## [0.2.0] - 2026-08-06

Con esto Raptor deja de poder dibujar solo colores planos. Un motor de juegos
sin imágenes no es una herramienta para hacer juegos.

### Añadido (Sprites y texturas)
- **`components/render/texture.js`** — `Texture`: una imagen en la GPU, desde una
  URL, un `<canvas>`, píxeles en crudo o un color liso. Es **usable desde el
  primer frame**: nace como un píxel blanco de 1×1 y se cambia sola cuando la
  imagen llega, así que nada tiene que esperar ni revienta mientras tanto
  (`texture.loaded` es la promesa, para quien prefiera esperar). Resuelve de una
  vez las tres trampas de WebGL 1: la **Y invertida** (la primera fila de una
  imagen es la de arriba, la de una textura la de abajo), los **lados que no son
  potencia de dos** (no admiten mipmaps ni `REPEAT`, y pedirlos dibuja la textura
  en negro sin decir por qué) y el propio tiempo de carga. `setSmooth` alterna
  `NEAREST` —por defecto, para pixel art nítido— y `LINEAR`.
- **`components/shapes/sprite.js`** — `Sprite`: un quad que dibuja **parte** de
  una textura. `setFrame({ x, y, width, height })` toma el rectángulo **en
  píxeles**, que es como se mide una hoja de sprites, y lo convierte a
  coordenadas 0..1. El color actúa como **tinte** (el shader multiplica el
  téxel), así que blanco no toca nada, un color tiñe y el alfa desvanece: poner
  un personaje en rojo al recibir un golpe no necesita una segunda imagen.
  `setFlip` voltea la imagen sin tocar la transformación — girarla lo pondría
  boca abajo.
- **`components/render/spriteSheet.js`** — `SpriteSheet` corta una textura en
  rejilla (con `margin` y `spacing`); `Animation` guarda **tiempo**, no un
  contador de fotogramas, así que a 8 fps un ciclo dura lo mismo a 30 Hz que a
  144; y `Animator` le pone nombres (`play("andar")`). Volver a pedir la
  animación que ya está sonando es un no-op, que es lo que evita el personaje
  congelado a media zancada.
- **Capas de dibujo**: `shape.setLayer(n)` decide el orden — bajas primero, y
  dentro de una capa manda el orden de inserción. El motor reordena solo cuando
  algo cambia, no en cada frame. Sin esto, la única forma de poner un fondo
  detrás era añadirlo el primero y no cambiar de opinión nunca.
- **Demo `sprites.html`** (fuente `sprites/spritesDemo.js`): un mapa con suelo
  por tiles, árboles, una moneda girando y un personaje animado que se voltea al
  cambiar de sentido. La hoja de sprites se **dibuja al vuelo** con un canvas 2D
  y se sube con `Texture.fromCanvas`, así que la página sigue siendo un único
  archivo que se abre desde `file://` sin nada al lado — el mismo enfoque que el
  sonido sintetizado. Panel con la hoja a la vista, el fotograma actual y sus UV,
  velocidad de animación, tintes, filtrado y visibilidad de las copas.
  Los troncos van por debajo del jugador y las copas por encima, aunque se añaden
  al revés: se puede caminar *detrás* de un árbol.

### Cambiado
- **Varios programas de shader.** `components/render/shaders.js` cachea los
  programas por (contexto, tipo) en vez de haber uno solo. `Shape` expone
  `program` y un `bindAttributes` que las subclases amplían, de modo que un
  sprite añade sus coordenadas de textura sin tocar las matrices. Las formas de
  color y los sprites **conviven en la misma escena** (en la demo, la sombra del
  personaje es un `Circle` normal).
- **Los arrays de atributos se desactivan tras dibujar.** Son estado global, no
  del programa: dejar uno encendido hacía que la forma siguiente leyera un búfer
  que su shader nunca pidió. Con un único programa no se notaba; con dos, sí.
- **Los errores de shader lanzan** en lugar de abrir un `alert()`. Una librería
  no tiene por qué abrir un modal, y una traza dice qué forma pidió el programa.

## [0.1.0] - 2026-08-06

Raptor pasa de ser un montón de componentes con demos alrededor a ser un
**framework**: una superficie pública, un shell de aplicación y un build que
sigue el grafo de módulos.

### Añadido (El framework)
- **`raptor.js`** — entrada única: `import { App, Rectangle } from "./raptor.js"`.
  Junto a **`components/index.js`** define la **superficie pública** (61 nombres):
  si algo está ahí, se puede usar y no se mueve sin una nota aquí; si no está, es
  detalle interno.
- **`package.json`** con `type: module`, versión y un **mapa de `exports` por
  capa**, así que se puede importar todo (`raptor-engine`) o solo una parte
  (`raptor-engine/physics`).
- **`components/app.js`** — `App`, el shell. `App.boot(opciones, setup)` espera al
  documento, inyecta los estilos, monta `#app`/`#stage`/`#panel`, crea el canvas y
  el contexto, engancha teclado y mandos táctiles, y arranca el bucle **después**
  de que `setup` termine. Expone `add`, `onUpdate`, `addPanel`, `addOverlay`,
  `pause`/`resume`, `toggleFullscreen`, `resize`/`watchResize` y eventos
  `resize`/`fullscreenchange`. **`app.use(plugin)`** es el punto de extensión: con
  `install(app)` el plugin se configura solo; con `step(dt)` o `update(dt)` entra
  directamente en el bucle (un `World` de física cumple lo segundo).
- **`components/ui/`** — `el()`, `card()`, `kv()`, `slider()`, `select()`,
  `button()`, `hint()`, `injectStyles()` y `BASE_STYLES`, más `fullscreen.js` con
  la API prefijada de Safari y un `onFullscreenChange` (hace falta: se puede salir
  con Escape sin tocar el botón).
- **`components/input/`** — `Keyboard` separa **teclas mantenidas** (`isDown`,
  `axis`) de **acciones** (`on`, una vez por pulsación, ignorando la repetición
  automática), y suelta todo al perder el foco, que es lo que evita que cambiar de
  pestaña acelerando deje el acelerador pegado. `TouchPad` monta los mandos sobre
  el canvas y **escribe en el mismo conjunto de teclas**, así que dedo y teclado
  no pueden contradecirse; los pedales capturan el puntero y los taps van en
  `pointerdown`, no en `click`.
- **`dist/raptor.js`** (librería ESM) y **`dist/raptor.global.js`** (para
  `<script src>`, deja `window.Raptor`), generados por el build.
- **`tools/test.mjs`** y `npm test`: 51 comprobaciones que ejecutan las páginas
  generadas en un Chromium real (SwiftShader, sin GPU). Si Playwright no está
  instalado lo dice y sale con 0 en vez de romper el checkout.

### Cambiado
- **El build sigue los `import`, no una lista.** `tools/build-standalone.mjs` pasa
  a ser **`tools/build.mjs`**: lee el grafo de módulos desde cada entrada, los
  ordena por dependencias y **falla** —diciendo qué dos archivos— si dos declaran
  el mismo nombre de nivel superior. Las páginas generadas son un `<script>`
  plano, donde eso es un `SyntaxError` que deja la página en blanco (`const`,
  `class`) o un solapamiento silencioso (`function`); las listas escritas a mano
  hicieron que ocurriera más de una vez. Añadir un módulo a una demo es ahora
  importarlo. También detecta ciclos y comprueba que cada nombre público existe
  de verdad en el bundle.
- **Las cinco demos pasan por el framework.** `el()` estaba copiado literalmente
  en cuatro archivos, `kv()` en tres, `slider()` en tres, el arranque en cuatro y
  el conjunto de teclas pulsadas en tres; las demos sumaban 2682 líneas frente a
  2709 del motor. Ahora suman **2344** y ninguna vuelve a escribir ese armazón.
  `components/main.js` se convierte en el hola-mundo del framework.
- **Teclas mantenidas en lugar de eventos repetidos**: las flechas del demo de
  blindaje y la torreta manual (Q/E) de la batalla se leen del estado del teclado
  en cada frame, así que giran a velocidad constante en grados por segundo en vez
  de depender de la configuración de repetición del sistema — y no hay forma de
  que se queden girando.
- **`RaptorEngine`** gana `stop()` y `running`, y `start()` es idempotente (dos
  bucles duplicarían cada delta). Al reanudar se descarta la marca de tiempo, de
  modo que el frame siguiente a una pausa recibe `dt = 0` y no todo el rato que
  estuviste fuera. `createWindow(mount, { width, height })` acepta el tamaño.
- `.github/workflows/deploy.yml` construye con `tools/build.mjs`, así que un
  despliegue ya no puede salir con una página en blanco por nombres duplicados.

## [Sin publicar] - 2026-07-22

### Añadido (Banco de pruebas: motor y caja)
- **`components/vehicles/engine.js`**: `Engine` modela una **curva de par**
  (sube desde el ralentí, pico a media vuelta, caída hacia el corte) con una
  parábola por tramo que pasa exactamente por los valores de ralentí y corte que
  se le den. La **potencia se deriva**, no se configura: `P = T · ω`, y por eso
  su pico cae a más vueltas que el de par (por defecto 340 Nm @ 3400 rpm y
  247 CV @ 6280 rpm). `peakPower` lo encuentra muestreando la curva.
- **Modo mecánico en `Gearbox`**: con relaciones reales y un `Engine`, las
  revoluciones **vuelven** desde la velocidad a través de la transmisión
  (`engineRpm`) y expone `wheelTorque`, `wheelForce`, `gearTopSpeed` y `power`,
  para que quien llame integre física de verdad. Sin esos parámetros conserva el
  modelo normalizado que usa la batalla, así que allí nada cambia.
- **Demo `dyno.html`** (fuente `vehicles/dynoDemo.js`): recta de **420 × 9 m**
  (unas 47 veces más larga que ancha) con integración longitudinal real
  (tracción con tope de agarre, resistencia aerodinámica ∝ v², rodadura, frenos).
  Panel con marcha, velocidad, **cuentavueltas**, par, fuerza a la rueda,
  potencia y aceleración en g; **curva de par y potencia en vivo** con marcas en
  los picos y la posición actual del motor; **sliders** de par máximo, régimen de
  par máximo, corte y grupo final; **cronómetro** de 0-100 km/h, 400 m con
  velocidad de paso, distancia y G máxima. Caja automática o manual. La cámara se
  aleja con la velocidad. Entrada de desarrollo `dyno-dev.html`.
- **Controles táctiles** sobre la pista, para poder probarlo en el móvil:
  **GAS** y **FRENO** como pedales (se mantienen pulsados, con captura de
  puntero para que soltar fuera del botón también los suelte), **▲/▼** de marcha,
  **AUTO/MAN** y **↺** de reinicio. Teclado y táctil alimentan el mismo estado,
  así que ninguno pisa al otro; los botones de marcha se atenúan en automática y
  el pad se compacta en pantallas estrechas para no tapar la pista.
- **`components/audio/engineSound.js`**: `EngineSound` sintetiza la nota del
  motor con Web Audio, sin ficheros, para que las páginas sigan abriéndose desde
  `file://`. El tono es la **frecuencia de encendido** (`f = rpm/60 ·
  cilindros/(tiempos/2)`, o sea `rpm/30` en un cuatro cilindros de cuatro
  tiempos: 27 Hz al ralentí, 227 Hz en el corte). Sobre ella se apilan armónicos
  en diente de sierra y ruido en banda para el soplido, y un **paso bajo que se
  abre con la carga** da la sensación de esfuerzo. Un cambio de marcha **corta la
  nota**, igual que corta la transmisión. El primer clic, toque o tecla arranca
  el audio (los navegadores lo exigen) y **🔊 / M** silencia. Si no hay Web Audio
  todo queda en no-op, así que quien llame no necesita comprobarlo.
- **Pantalla completa** en el banco de pruebas (**⛶ / F**, con los prefijos de
  Safari): la pista se lleva todo el alto y el panel queda al lado con scroll
  —debajo en pantallas estrechas—. Como el panel puede quedar fuera de vista, un
  **HUD compacto** sobre la pista mantiene a la vista marcha, velocidad y
  cuentavueltas.
- Portada (`index.html`) con la nueva tarjeta.

### Corregido
- **`RPM_TO_RAD` duplicada** como `const` en `engine.js` y `gearbox.js`: en el
  build autocontenido ambas caen en el mismo ámbito y eso es un `SyntaxError`
  que dejaba la página en blanco. La de la caja pasa a ser `RPM_PER_RAD` (la
  inversa, con nombre y semántica distintos).
- **`toggleMode` como `const` flecha** en el banco de pruebas: el handle de
  depuración la referenciaba antes de su declaración y las flechas no se izan.
  Pasa a ser una declaración de función.

### Cambiado (Colisiones por la forma del vehículo)
- **Los cuerpos dejan de chocar como círculos**: el casco colisiona por su
  **contorno real** reutilizando `collide()` (SAT) y `boundingRadius()` de
  `components/physics/`, tanto contra el escenario como entre tanques. Un filtro
  por radio descarta lo lejano y solo entonces se resuelve el solapamiento.
- Se nota en el juego: el mismo casco para a **1,348 u** de un bloque puesto de
  morro (su semilargo, 0,400) y a **1,223 u** de costado (su semiancho, 0,275).
- Los límites del mundo (`TANK_BOUNDS`) pasan a ser una red de seguridad en el
  borde del mapa: antes recortaban a todos a la misma distancia y **tapaban** las
  diferencias de forma; ahora manda la colisión del casco.

### Añadido (Visualizar el escuadrón)
- **Flechas de escuadrón**: cada aliado vivo que queda fuera de la vista tiene un
  indicador azul fijado al borde de la pantalla apuntando hacia él, que
  desaparece en cuanto entra en cuadro.
- El panel de escuadrón muestra **la distancia** a cada aliado.

### Corregido
- **`worldPolygon` duplicada** en `ballistics.js` y `physics/collision.js`: en el
  build autocontenido ambas acaban como globales y una pisaba a la otra. La de
  balística pasa a llamarse `hullOutline`.

### Añadido (Modo por equipos: rey de la colina)
- **Dos escuadrones enfrentados** en `drive.html`: el jugador y **5 aliados**
  (azules) despliegan al oeste, **5 enemigos** (rojos) al este, con el objetivo
  entre medias. El tanque del jugador conserva los colores de su diseño.
- **Zona central** (disco translúcido) que se gana **controlándola 30 s**: un
  bando solo suma mientras está **solo** dentro, con los dos presentes el reloj
  **se para** («en disputa») y con la zona vacía ambos marcadores decaen. El
  número ayuda con rendimientos decrecientes (×1,6 máximo). El disco cambia de
  color según quién manda.
- **Final con motivo:** victoria por control o por aniquilar al escuadrón
  enemigo; derrota si el enemigo controla la zona o si te destruyen — el banner
  dice cuál de las cuatro.
- **Sin fuego amigo:** los proyectiles atraviesan a los tanques del mismo bando.
- **IA con estado `ADVANCE`** (`tankAI.js`): toma y defiende el terreno que se le
  asigna (`objective`, `objectiveRadius`) en vez de deambular, y cada tanque
  recibe un punto distinto alrededor del centro para desplegarse por la zona.
  Además ya no persigue solo al jugador: ataca al **rival vivo más cercano**.
- **HUD:** tarjeta de objetivo al frente del panel con una barra por bando, los
  segundos acumulados y el estado de la zona; rosters separados para tu
  escuadrón y el enemigo; el minimapa dibuja la zona y a los aliados en azul.

### Añadido (Balística en la batalla)
- **`drive.html` pasa a usar el modelo de penetración completo** en vez de daño
  plano: los proyectiles se lanzan por *raycast* contra el **casco poligonal** de
  cada tanque (`raycastShape`), y el impacto se resuelve con `resolveShot`, de
  modo que importan la **cara golpeada** y el **ángulo**.
- **`Armor.forHull(shape, {front, side, rear})`**: deriva el blindaje por cara de
  la propia silueta del casco, clasificando cada arista según hacia dónde mira en
  el espacio local. Funciona con cualquier casco convexo — rectángulo, triángulo,
  hexágono y cuña reparten sus caras solos.
- **Blindaje, penetración y munición por diseño**: Ligero 30/18/14 con cañón de
  55 mm … Pesado 105/62/45 con 145 mm. Los enemigos cargan el proyectil de su
  diseño; el jugador elige entre **AP, APCR, HEAT y HE** con la tecla **C**.
- **Rebote**: un proyectil que patina **sigue volando**, más lento y con menos
  penetración, y puede impactar en otra cosa.
- **HUD**: marcadores de impacto de colores en el mundo (penetra / esquirlas /
  rebote / no penetra) e informe en el panel con cara, ángulo, **blindaje
  efectivo** y penetración.

### Corregido
- **Winding del casco en cuña** (`Cazacarros`): estaba definido en sentido
  horario, y `raycastShape` deduce la normal saliente asumiendo **antihorario**.
  Con el orden anterior sus normales apuntaban hacia dentro, así que todos los
  impactos contra ese casco se habrían resuelto como rebote.

### Añadido (Mapa y puntería)
- **Arena diez veces mayor**: `drive.html` pasa de 18 × 13 a **57 × 41** unidades
  (√10 más larga por lado, es decir **10× el área**), con **78 obstáculos**
  dispersos desde una semilla fija (mismo mapa en cada carga) y **12 enemigos**
  repartidos en anillo alrededor del inicio. Rejilla cada 4 unidades.
- **Auto-apuntado** (`components/controls/autoAim.js`): `AutoAim` cede la torreta
  a una política de selección de objetivo, y un botón recorre el ciclo
  **off → más cercano → menos vida → más vida → más fuerte → off**. Solo elige
  objetivo y apunta: nunca dispara. Los empates se rompen por distancia y el
  objetivo actual gana el empate exacto, para que el cañón no oscile.
- **`Tank.power`**: amenaza de diseño (resistencia × daño por segundo), que es lo
  que ordena el modo «más fuerte».
- **Fuego automático**: botón **AUTO** (tecla **F**, también en móvil) que
  mantiene el gatillo. Con un objetivo enganchado no malgasta proyectiles —
  espera a que la torreta esté **alineada** (4° de margen) y **no dispara si hay
  cobertura por medio**; sin objetivo equivale a tener el gatillo apretado.
- **`Tank.aimErrorTo(punto)`**: grados que le faltan al cañón para estar sobre un
  punto. Lo usan el fuego automático y la IA enemiga (que deja de duplicar el
  cálculo de ángulos).
- **Demo:** tecla **T** (o botón 🎯, también en móvil) cicla el modo; el objetivo
  enganchado se marca con una **retícula** en el mundo y un círculo en el
  minimapa, y el panel muestra el modo, el enemigo fijado, su vida y la
  distancia. Prioridad de apuntado: giro manual (Q/E) > auto-apuntado > puntero.

### Añadido (Transmisión)
- **Caja de cambios** (`components/controls/gearbox.js`): `Gearbox` da al
  vehículo una transmisión real. Cada marcha alcanza una fracción del tope de
  velocidad (`ratios`): las cortas dan **más par** pero se quedan sin vueltas y
  la larga es la única que llega al máximo. Las **revoluciones** (0..1) salen de
  la banda de la marcha y una **curva de par** ahoga el motor abajo y lo hace
  perder fuerza cerca del corte; cambiar **corta la transmisión** durante
  `shiftTime`.
  - **Automática:** cambia sola por revoluciones, con histéresis
    (`upshiftAt`/`downshiftAt`) para no saltar entre dos marchas, y engrana la
    **marcha atrás** al pedir retroceso desde parado.
  - **Manual:** el jugador recorre `R · N · 1 · 2 · …`; dejar una marcha larga a
    pocas vueltas ahoga el motor y estirarla topa con el limitador.
- **`TankController` acepta una caja** (`gearbox`): la acelera con el par de la
  marcha y limita la velocidad a la de esa marcha; pedir el sentido contrario al
  engranado **frena**. Sin caja, el comportamiento anterior no cambia.
- **Una caja por diseño de tanque**: el Pesado lleva 3 marchas y cambia en 0,5 s;
  el Ligero, 5 marchas y 0,16 s.
- **Demo `drive.html`:** panel de caja de cambios con **marcha engranada**,
  **cuentavueltas** (amarillo/rojo al acercarse al corte) e interruptor
  **automática/manual**; **G** alterna el modo y **Z**/**X** cambian de marcha
  (también con botones, útiles en móvil). Los enemigos usan caja automática.

### Añadido (Enemigos y combate)
- **IA por máquina de estados finitos** (`components/controls/tankAI.js`):
  `TankAI` gobierna un tanque enemigo con cuatro estados —
  **PATROL** (deambula entre puntos al azar) → **CHASE** (persigue al objetivo) →
  **ATTACK** (mantiene la distancia, apunta y dispara al estar alineado) →
  **RETREAT** (rompe el contacto al bajar del umbral de vida, sin dejar de
  apuntar). Incluye **línea de tiro** opcional (`isBlocked`) para no disparar a
  través del escenario y **detección de atasco** que da marcha atrás y gira. No
  toca el motor ni las armas: escribe en un `TankController`, apunta la torreta y
  levanta `wantsToFire`. Etiquetas legibles en `AI_STATE_LABEL`.
- **Salud y barra de vida en `Tank`**: integridad (`hp` / `maxHp` por diseño),
  `takeDamage()` y una **barra flotante sobre el casco** que no rota con él y
  pasa de verde a amarillo y rojo (solo se recolorea al cruzar umbral, para no
  re-subir el buffer cada frame). La lleva **tanto el jugador como los enemigos**.
- **Stats de combate por diseño**: Medio 100 HP / 25 daño, Ligero 65 / 13 (rápido
  de recarga), Pesado 170 / 42 (lento) y Cazacarros 90 / 36.
- **Demo `drive.html` convertida en batalla**: cuatro enemigos con IA sobre el
  mapa, **combate real** enganchando `Tank.muzzle` y la torreta a
  `components/weapons/` (proyectiles que impactan contra tanques y escenario,
  con fuego amigo), separación entre tanques, pecios al ser destruidos, banner de
  **victoria/derrota**, botón de nueva batalla, **botón de disparo táctil** para
  móvil y panel que muestra **el estado vivo de la FSM de cada enemigo** con su
  barra de vida. El minimapa dibuja aliados y enemigos.

### Añadido (Vehículos)
- **Tanques con torreta móvil** (`components/vehicles/tank.js`): `Tank` arma un
  vehículo con formas del motor — **casco** (lo conduce un `TankController`) más
  **torreta y cañón que giran independientemente** del casco, con ángulo absoluto
  del mundo y cadencia de giro (`traverse`) por diseño. API: `aimAt(punto, dt)`,
  `traverse(dir, dt)`, `sync()`, `addTo/removeFrom(game)` y `muzzle` (boca del
  cañón, lista para el módulo de armas).
- **Cuatro diseños** (`TANK_DESIGNS`) que varían la **forma** y las prestaciones:
  **Medio** (casco `Rectangle`, torreta `Circle`), **Ligero** (`Triangle` +
  pentágono, rápido y de torreta ágil), **Pesado** (hexágono `RegularPolygon` +
  `Circle`, lento y macizo) y **Cazacarros** (`Polygon` en cuña + `Square`, con
  torreta lenta).
- **`Camera.screenToWorld()`** y `viewExtents()`: convierten coordenadas de
  puntero a mundo teniendo en cuenta paneo y zoom (base para apuntar y para el
  *picking* del editor).
- **Demo `drive.html`:** selector de tanque (botones y teclas 1-4), la **torreta
  apunta con el ratón o el dedo** sobre el lienzo (Q/E la giran a mano), el
  minimapa dibuja cañón y casco por separado, y la telemetría muestra el ángulo
  de torreta. La colisión usa el radio de cada diseño.

### Añadido (Cámara)
- **Cámara 2D** (`components/camera.js`): ventana móvil sobre el mundo con centro
  (x, y) y zoom. `Camera.follow(objetivo, dt)` sigue suavemente (independiente
  del frame-rate) y `bounds` limita el centro a los bordes del mapa. Integrada en
  `RaptorEngine` (`game.camera`, por defecto identidad → escenas existentes sin
  cambios); todas las entidades se dibujan a través de ella. `Shape.draw(camera)`
  aplica paneo y zoom (mundo → pantalla).
- **Demo `drive.html`:** el mapa ahora es **mayor que la pantalla** (~18 × 13),
  con muros perimetrales, rejilla de referencia y más obstáculos; la **cámara
  sigue al tanque** y se frena en los bordes del mapa. HUD muestra la posición.
  - **Colisiones:** el tanque (círculo) choca con muros y obstáculos (cajas AABB)
    mediante resolución por expulsión (*push-out*); frena en un golpe frontal
    pero desliza al rozar. Ya no los atraviesa.
  - **Minimapa** en el panel: mapa completo con los obstáculos, el tanque (con
    rumbo) y el recuadro de la zona visible; rejilla más clara para percibir el
    movimiento de la cámara.

### Añadido (Controles)
- **Controlador de movimiento estilo tanque** (`components/controls/`):
  - `tankController.js` — `TankController` mueve una forma como un tanque de
    orugas: acelerador hacia adelante/atrás según la orientación, giro del casco
    **sobre su eje** (giro neutral), fricción al soltar y límites opcionales
    (`bounds`). Es input-agnóstico (`setInput` / `hold`) y trae bindings de
    **teclado** (WASD + flechas, `bindKeys()`) y **táctil/ratón** (botones en
    pantalla vía *pointer events*, `bindTouch()`); ambos alimentan el mismo
    estado, así que el multitáctil combina avanzar y girar. Expone `forward` y
    `velocity`. Sigue la convención del motor (rotación CCW, local +Y = adelante).
- **Demo `drive.html`** (fuente `controls/driveDemo.js`): un tanque manejable
  (casco + torreta + cañón) por un arena con obstáculos de referencia y HUD
  (velocidad, rumbo, acelerador y teclas activas). **Funciona en móvil**: D-pad
  táctil superpuesto al lienzo (giro a la izquierda, acelerador a la derecha) y
  diseño responsive que apila el panel bajo el lienzo en pantallas estrechas.
  Entrada de desarrollo `drive-dev.html`. Handle `window.raptorDrive`.

### Añadido (Despliegue)
- **Publicación en GitHub Pages** en <https://jukoleda.github.io/raptor-project/>
  mediante `.github/workflows/deploy.yml`, que regenera las páginas
  autocontenidas y despliega en cada push a `main`.
- **Portada** (`index.html`, escrita a mano) que enlaza las tres demos.

### Cambiado (Despliegue)
- La demo de formas del motor pasa de `index.html` a **`engine.html`** para que
  la raíz del sitio sea la portada. `build-standalone.mjs` genera ahora
  `engine.html` (antes `index.html`).

### Añadido (Armas y balística)
- **Módulo de armas** (`components/weapons/`):
  - `ballistics.js` — balas como **raycast** (segmento barrido) contra las aristas
    del blanco: da punto de impacto y normal de la cara, evitando *tunneling*.
    Modelo de penetración `blindajeEfectivo = nominal / cos(θ)` con resultado
    **penetra / rebota (≥70°) / no penetra**.
  - `bullet.js` — proyectil con posición previa para colisión continua.
  - `weapon.js` — arma con penetración, velocidad de boca, recarga y daño.
  - `armor.js` — blindaje por cara (frontal/lateral/trasera) e integridad (HP);
    helper `Armor.rectangle`.
  - `projectiles.js` — **tipos de proyectil básicos** con su **esquema de daño**:
    `AP` (perforante, polivalente), `APCR` (subcalibre: más penetración, menos
    daño, rebota antes), `HEAT` (carga hueca: ignora la inclinación del blindaje
    y no rebota) y `HE` (alto explosivo: poca penetración pero mucho daño, y aun
    sin penetrar astilla al blanco con esquirlas). Cada tipo escala penetración y
    daño del arma y ajusta el modelo de penetración (`ricochetAngle`,
    `normalizes`); `resolveShot()` resuelve impacto → HP según el tipo.
  - `ballistics.js` — `evaluateImpact` acepta `normalizes` para que los cargas
    huecas / HE penetren el blindaje nominal sin bonificación por ángulo.
- **Demo `tanks.html`** (fuente `weapons/tanksDemo.js`): cañón que dispara contra
  un blanco cuyo blindaje se puede **rotar** para ver PENETRA / REBOTE / NO PENETRA
  según el ángulo, con **selector de munición** (AP/APCR/HEAT/HE), HUD (cara,
  ángulo, blindaje efectivo, penetración y daño causado) y barra de integridad.
  Controles: Espacio / clic disparan, ←/→ rotan, teclas 1-4 cambian de munición,
  sliders de penetración base, ángulo y blindaje frontal. Handle
  `window.raptorTanks` (expone `setAmmo` y `PROJECTILES`).
- **Build:** `tools/build-standalone.mjs` genera también `tanks.html`; entrada de
  desarrollo `tanks-dev.html`.
- **Alcance:** balas rectas (sin gravedad) y respuesta por cara plana;
  penetración por ángulo/blindaje con esquema de daño por tipo de proyectil
  (incluye esquirlas de HE al no penetrar). Aún sin sobrepenetración, daño por
  área/radio real ni blindaje espaciado.

### Añadido (Física — Fase A: colisiones)
- **Módulo de física** (`components/physics/`):
  - `Body` — componente que se adjunta a una forma: tipo (`static` / `dynamic`),
    velocidad, masa/`invMass`, restitución (rebote) y filtrado de colisión
    (`groupIndex` estilo Box2D + `category`/`mask`).
  - `collision.js` — detección convexa: círculo-círculo, **SAT** polígono-polígono
    y círculo-polígono; devuelve normal + penetración. Aprovecha que todas las
    formas son convexas.
  - `World` — `step(dt)`: integra, detecta y resuelve (corrección posicional +
    impulso con restitución), con **grupos de colisión** y **límites** (bounds)
    del mundo. Escala O(n²), suficiente para el tamaño actual.
- **Colliders en las formas:** `getColliderVertices()` en rectángulo, cuadrado,
  triángulo y polígonos; `Circle` se trata como círculo real (`colliderShape`).
- **`RaptorEngine`:** el `renderLoop` calcula **delta-time** y ejecuta *updaters*
  (`addUpdater(fn)`) antes de dibujar. Base para física/animación/input.
- **Editor con física:** controles de **cuerpo** (dinámico / estático / sin física),
  **grupo** de colisión y **rebote** por forma, más **Play/Pausa**, **Gravedad**
  y **Reiniciar** (restaura posiciones y velocidades). Handle de depuración
  `window.raptorEditor`.
- **Nota de alcance:** Fase A es rigid-body **lineal** (sin respuesta angular) y no
  incluye soft body, que queda para una fase posterior (PBD + geometría dinámica).

### Añadido (Editor visual)
- **Editor básico de escena** (`editor.html`, fuente en `editor/editor.js`):
  canvas del motor + panel para **añadir** formas, **listarlas** y **seleccionarlas**,
  y **editar en vivo** color, posición, rotación y escala de la seleccionada, más
  **eliminar**. La edición es directa porque el motor lee el transform de cada
  entidad en `draw()`. Se genera autocontenido igual que `index.html`.
- **`RaptorEngine`**: `createWindow(mount)` admite montar el canvas en un
  contenedor (por defecto `document.body`) y expone `engine.canvas`; nuevo
  `remove(entity)` para quitar entidades.
- **`tools/build-standalone.mjs`** ahora genera varias páginas (`index.html` y
  `editor.html`) desde un mismo pipeline. Entrada de desarrollo `editor-dev.html`.

### Añadido (Distribución)
- **`index.html` autocontenido.** Nuevo build de un solo archivo con gl-matrix y
  todo el motor embebidos, que se abre en cualquier navegador con doble clic, sin
  servidor ni internet (funciona por `file://`). Es un archivo generado.
- **`tools/build-standalone.mjs`** genera ese `index.html` a partir de los módulos
  de `components/` y `vendor/gl-matrix-min.js` (desenrolla import/export e inlinea
  todo). Regenerar con `node tools/build-standalone.mjs`.
- **`vendor/gl-matrix-min.js`**: copia vendorizada de gl-matrix 3.4.3 para el build.
- La entrada de desarrollo basada en módulos ES se movió a **`dev.html`** (sigue
  usando gl-matrix por CDN y requiere servirse por HTTP).

### Añadido (Fase 3 — Sistema de formas)
- **Clase base `Shape`** (`components/shapes/shape.js`) que encapsula todo el
  pipeline común: shaders, buffers, transform (posición, rotación, escala, color)
  y `draw()`. Cada figura solo implementa `getVertices()` y su modo de dibujo.
- **Programa de shaders compartido y cacheado por contexto** (`WeakMap`): se
  compila y enlaza una sola vez y lo reutilizan todas las figuras, en lugar de
  recompilarlo por objeto.
- **Primitivas nuevas:** `Rectangle`, `Square`, `Triangle`, `Circle`,
  `RegularPolygon` (N lados) y `Polygon` (puntos arbitrarios, convexo).
- **API fluida (encadenable):** `setColor`, `setPosition`, `setScale`,
  `setRotation`, `setDepth` e `init()` devuelven la instancia. Recolorear tras
  `init()` reescribe el buffer de color sin reconstruir la geometría.
- **Barrel `components/shapes/index.js`** para importar todas las figuras de una.
- **Motor basado en entidades.** `RaptorEngine` ahora expone `add(entity)` y
  `start()`, y el `renderLoop` dibuja todas las entidades registradas. Sustituye
  al antiguo `draw()` que tenía un cuadrado cableado. `Square` se movió fuera de
  `raptorEngine.js`.

### Corregido (Fase 1 — Render loop)
- **Bucle de render unificado.** Antes existían tres bucles `requestAnimationFrame`
  independientes y sin orden garantizado (`drawClearColor`, `clearScreen` y
  `Square.draw`), lo que podía provocar parpadeo o que el objeto desapareciera.
  Ahora hay un único `renderLoop` en `RaptorEngine` que ejecuta, en orden y
  dentro del mismo frame: limpiar pantalla → dibujar → agendar el siguiente frame.
- **Configuración de GL movida a inicialización.** `clearColor` y el estado del
  contexto ya no se reconfiguran en cada frame; se establecen una sola vez en el
  nuevo método `configure()`.
- `Square.draw` ya no se auto-agenda con `requestAnimationFrame`; el motor es
  quien controla el frame.

### Corregido (Fase 2 — Bugs y limpieza)
- **Uniform fantasma eliminado.** Se quitó `getUniformLocation(..., "uScale")`,
  que apuntaba a un uniform inexistente en el shader y siempre devolvía `null`.
  El escalado se sigue aplicando correctamente mediante `mat4.scale`.
- **Carga duplicada de script eliminada.** `index.html` cargaba `raptorEngine.js`
  por partida doble (etiqueta `<script>` + `import` en `main.js`). Ahora solo se
  carga `main.js`, que importa el motor.
- **Estado GL adecuado para 2D.** Se desactivó `DEPTH_TEST` (innecesario en 2D) y
  se activó el blending alpha (`BLEND` + `blendFunc`) para soportar transparencias.
- Se eliminó código muerto y bloques comentados (arrays de colores alternativos,
  llamadas `requestAnimationFrame` comentadas, `vertexCount` sin uso).

### Cambiado (Dependencias)
- **gl-matrix actualizado de 2.8.1 a 3.4.3** vía CDN, con su hash SRI actualizado.
  La v3 expone sus módulos bajo el namespace global `glMatrix`, por lo que el
  código ahora accede a `glMatrix.mat4` en lugar del antiguo global suelto `mat4`.

### Otros
- `index.html`: título cambiado de "Document" a "Raptor Engine".
