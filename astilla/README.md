# Astilla

Motor de escenas en 3D sobre three.js. Nació dentro de Huacal: cada canción es un mundo que se arma, avanza y se desarma. Aquí no hay música, cuentas ni letras, así que sirve para cualquier otra cosa que avance: una página, un juego, una presentación.

Demo: https://ventralcoma-source.github.io/huacal/astilla/

## Qué trae

- Cielo, niebla, nubes volumétricas, sombras, brillo, profundidad de campo y oclusión ambiental.
- Aire: humo que se mueve y se pinta con las luces del mundo, con haces de sol entre las cosas.
- Reflejos reales en agua y pisos lisos, barrido de movimiento y lentes: ojo de pez, vigilancia y consola vieja.
- Cámara de cine: viaja entre tomas y corta con el pulso.
- Tres niveles de calidad. En automático empieza según la tarjeta y baja solo si no alcanza.
- Ciclo de los mundos: entran y salen con transición, y se sueltan de memoria los que ya no se usan.
- Cámara que viaja sola entre encuadres.
- Pulso para mover las cosas con un ritmo.
- Piezas listas: agua, terreno, pasto, velas, esqueletos con articulaciones, formas esculpidas, estrellas, polvo, haces de luz, madera, materiales con relieve y muros con shader propio.

## Usarlo

Necesita three.js 0.170 y un `importmap`:

```html
<script type="importmap">{"imports":{
"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
"three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/",
"astilla":"./astilla.js"}}</script>
```

```js
import { inicia, registra, pon, paso, dibuja, alCuadro, mide, encuadra, camara, calidad, V3, hex, mira, pieza, caja, material, piso } from 'astilla';

registra('cubo', root => {
  piso(root, material('#20303a'));
  const c = pieza(root, caja(2, 2, 2), material('#e8553a'), 0, 1, 0);
  return {
    ink: '#fff', room: '#101a20', pitch: .3,
    look: p => mira({ sun: hex('#ffe2ba'), power: 2, sky: ['#0a1218', '#2a4452', '#0a1218'] }),
    layout() {},
    update(p, k, t) { c.rotation.y = t; c.scale.setScalar(k * (1 + p) + 1e-4); }
  };
});

inicia({ canvas: document.querySelector('canvas'), zonas: [] });
calidad('auto');
pon('cubo');
mide(innerWidth, innerHeight);
encuadra({ dir: V3(0, .3, 1), dist: 14 });

let antes = performance.now();
alCuadro(ahora => {
  const dt = Math.min(.05, (ahora - antes) / 1000); antes = ahora;
  paso(dt, { avance: .5 });
  camara(dt, ahora);
  dibuja(ahora);
});
```

## Un mundo

Es una función `(root, back)` que pone sus cosas y devuelve:

| Campo | Qué es |
| --- | --- |
| `look(p)` | Luz, cielo, niebla y acabado según el avance. `mira({...})` llena lo que falte |
| `update(p, k, t, dt)` | Cada cuadro. `p` avance de 0 a 1, `k` entrada y salida de 0 a 1, `t` tiempo |
| `layout()` | Se llama al cambiar el tamaño. `vista.tall` dice si es vertical |
| `ink`, `room` | Color del texto y del cuarto, para la página |
| `pitch` | Qué tan alta va la cámara. El motor no lo aplica: se usa al llamar `encuadra` |
| `cloud` | `0` mar de nubes, `1` nubes bajas. Sin este campo no hay nubes |
| `shake` | Cuánto tiembla la cámara |
| `tomas` | Lista de tomas propias para la cámara de cine. Sin esto usa las de `TOMAS` |
| `giro` | De 0 a 1, qué tanto se abre la cámara de cine. Sirve si el mundo tiene orillas |

`look` también acepta `aire` (humo), `bruma` (el que se queda en el piso), `haz` (peso del sol) y `espejo` (reflejo del piso). Si faltan, se calculan: entre más oscuro el mundo, más humo.

Una toma va de `a` a `b`:

```js
{ a: [-20, 0, .9, 0, .2, 1], b: [-6, 0, .7, 0, .4, 1], s: 6, foco: .4, lente: 1 }
```

Los números son giro, altura, distancia, a los lados, arriba, lente y, si se quiere, al fondo. Giro y altura son grados que se suman al encuadre; distancia y lente lo multiplican. `s` son los segundos que dura. `ladeo: [a, b]` inclina la cámara, en grados. `cine(true, { loco: .8 })` la hace más movida, de 0 a 1. `cine(true)` prende la cámara y `cine(false)` regresa al encuadre.

`zonas` son los lugares que ocupa lo del centro, `[x, z, medio ancho, medio fondo]`. El pasto, los cerros y las velas los respetan.

El pulso (`pulso.g` y `pulso.n`) se llena con `marca(dt, segundos, bpm)` o con `golpe()` cuando tengas el golpe real.
