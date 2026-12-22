# Huacal Radio

Versión de Huacal para transmitir en YouTube con música propia. No usa Spotify.

## Encenderla

1. Copia tus canciones en la carpeta `musica`. Nombre recomendado: `Artista - Título.mp3`.
2. Opcional, con el mismo nombre que la canción: `.lrc` para la letra sincronizada y `.jpg` o `.png` para la portada.
3. Abre una terminal en esta carpeta y corre:

```
python radio.py
```

4. En el panel pon el nombre del canal, el orden y el entorno de cada canción. Todo se guarda solo.

## Ponerla en OBS

1. Fuentes, `+`, **Navegador**.
2. URL: `http://127.0.0.1:5174/?aire`
3. Ancho 1920, alto 1080. Activa **Controlar audio mediante OBS**.
4. En Configuración, Avanzado, revisa que esté activa la aceleración por hardware de la fuente de navegador.
5. En YouTube Studio crea la transmisión, copia la clave en OBS (Configuración, Emisión) e inicia.

Si cambias canciones o entornos con la radio al aire, usa **Actualizar caché de la página actual** en la fuente de OBS.

## Teclas en el navegador

`C` panel, `N` siguiente, `espacio` pausa.

## Música

Solo música propia o con permiso escrito para transmisiones en vivo. Si usas beats o samples de otros, revisa que su licencia lo permita.
