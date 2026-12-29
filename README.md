# Huacal

Reproductor de Spotify y YouTube en 3D hecho con three.js. La aguja es la barra de progreso y el entorno cambia según el álbum.

Demo: https://ventralcoma-source.github.io/huacal/

Para conectar Spotify se necesita cuenta Premium.

Las escenas corren sobre [Astilla](astilla/), el motor de este mismo repositorio.

## YouTube

En **Conectar música** hay dos formas de usarlo:

- **YouTube:** tus Me gusta, tus listas y el buscador. Mientras la app de Google esté en modo de prueba, solo entran los correos agregados en Usuarios de prueba.
- **YouTube sin cuenta:** pega el enlace de una canción en el buscador.

El ID de cliente ya viene en `YT_CLIENT_ID`, dentro de `index.html`. Para usar uno propio:

1. En Google Cloud crea un proyecto y habilita YouTube Data API v3.
2. En Google Auth Platform configura la app como Externa y agrega tu correo en Usuarios de prueba.
3. Crea un cliente de tipo Aplicación web. En Orígenes autorizados de JavaScript agrega `https://ventralcoma-source.github.io` y, para local, `http://127.0.0.1:5173`.
4. Cambia `YT_CLIENT_ID` por el tuyo. El secreto no se usa.

El video queda a la vista porque así lo piden las reglas de YouTube: va en la pantalla de la rocola, o en una esquina si no cabe. El botón **Cambiar a tornamesa** alterna entre los dos muebles. El buscador tiene 100 búsquedas al día por proyecto, por eso busca con Enter y guarda los resultados un día.

## Correrlo en local

```
python -m http.server 5173 --bind 127.0.0.1
```

Abrir http://127.0.0.1:5173/

## Karaoke

El botón **Karaoke** (o la tecla `K`) pone la línea en grande abajo de los muebles, con una pelotita que cae en cada sílaba. Antes de cantar marca los últimos cuatro tiempos.

LRCLIB trae el tiempo de cada línea, no el de cada palabra. Dentro de la línea el tiempo se reparte por sílabas, así que es una aproximación. Si la letra trae tiempos por palabra, se usan esos.

Si la letra va desfasada del video, toca **Sincronizar** (o la tecla `S`) sin salir del karaoke: la línea se queda quieta y tocas **¡Ya!** cuando la empiecen a cantar. Se recuerda por canción.

## Cámara

Con un disco puesto, si nadie mueve el mouse por tres segundos, la cámara empieza a viajar por el fondo y la interfaz se quita. Cambia de toma con el golpe de la canción, y entre más rápido el tempo, más se aloca: tomas más cortas, más cortes, ladeos y empujones con el ritmo. En una balada va lenta. Al mover el mouse o tocar la pantalla, todo regresa. El botón **Cámara** (o la tecla `C`) la deja fija.

Con YouTube solo usa tomas que no pierden de vista el video. Si el sistema pide menos movimiento, la cámara no viaja.

## Letras grandes

Cuando la canción tiene letra sincronizada, cada línea también se arma como cartel. Cambia de lugar en cada una: a los lados de los muebles, arriba, abajo, cruzada o de un solo lado. Con YouTube solo va a los lados, para no tapar el video. Cada entorno tiene su tipografía, colores y técnica en la tabla `TEMA`. Las canciones sin entorno toman el estilo de su género (tabla `GENEROS`) y los colores de su portada. Mientras están, la frase chica de en medio no sale. El botón **Letras** cambia a otros estilos o las apaga.

La frase y la letra del panel usan la misma tipografía y color. En YouTube los videoclips traen intros y pausas que el disco no tiene. Huacal las toma de [SponsorBlock](https://sponsor.ajay.app) (datos de su comunidad, licencia CC BY-NC-SA 4.0) y recorre la letra sola. Si un video no está marcado, abre **Letra**, toca **Sincronizar** y luego la línea que estén cantando. Con `[` y `]` se afina medio segundo. Todo se recuerda por canción.

Las letras cambian con el ritmo:

- **Ritmo: tempo.** Ni Spotify ni YouTube dejan leer su audio, así que el tempo se saca una vez de la muestra pública de 30 segundos de iTunes y se acomoda con los tiempos de la letra.
- **Ritmo: en vivo.** En Chrome o Edge de escritorio, comparte el sonido de la pestaña y sigue los golpes reales. No graba nada.

## Huacal Radio

En `radio/` está la versión para transmitir en vivo con música propia, sin Spotify. Las instrucciones están en [radio/LEEME.md](radio/LEEME.md).
