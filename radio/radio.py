"""Huacal Radio: sirve la página y las canciones de la carpeta "musica" en tu propia computadora.

Uso:   python radio.py
Panel: http://127.0.0.1:5174/
OBS:   http://127.0.0.1:5174/?aire
"""
import json, os, re, sys, threading, webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

AQUI = Path(__file__).resolve().parent
MUSICA = AQUI / "musica"
AJUSTES = AQUI / "ajustes.json"
PUERTO = int(sys.argv[1]) if len(sys.argv) > 1 else 5174
AUDIO = {".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg", ".oga": "audio/ogg",
         ".opus": "audio/ogg", ".wav": "audio/wav", ".flac": "audio/flac", ".webm": "audio/webm"}
FOTO = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
TIPOS = {**AUDIO, **FOTO, ".lrc": "text/plain; charset=utf-8", ".html": "text/html; charset=utf-8"}
candado = threading.Lock()


def lee_ajustes():
    try:
        return json.loads(AJUSTES.read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def lista():
    MUSICA.mkdir(exist_ok=True)
    archivos = sorted((a for a in MUSICA.iterdir() if a.is_file()), key=lambda a: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", a.name.lower())])
    junto = {}
    for a in archivos:
        junto.setdefault(a.stem.lower(), {})[a.suffix.lower()] = a.name
    u = lambda n: n and "musica/" + quote(n)
    return {"canciones": [{"archivo": a.name, "url": u(a.name), "letra": u(junto[a.stem.lower()].get(".lrc")),
                           "portada": u(next((junto[a.stem.lower()][e] for e in FOTO if e in junto[a.stem.lower()]), None))}
                          for a in archivos if a.suffix.lower() in AUDIO], "ajustes": lee_ajustes()}


class Radio(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def de_casa(self):
        # solo atiende a esta computadora, aunque otra página web intente llamar a esta dirección
        casa = {f"127.0.0.1:{PUERTO}", f"localhost:{PUERTO}"}
        origen = self.headers.get("Origin")
        return self.headers.get("Host") in casa and (not origen or urlsplit(origen).netloc in casa)

    def manda(self, codigo, cuerpo=b"", tipo="application/json; charset=utf-8", extra=()):
        self.send_response(codigo)
        for k, v in (("Content-Type", tipo), ("Content-Length", str(len(cuerpo))), ("Cache-Control", "no-store"), *extra):
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(cuerpo)

    def do_GET(self):
        if not self.de_casa():
            return self.manda(403)
        ruta = unquote(urlsplit(self.path).path).lstrip("/")
        if ruta in ("", "index.html"):
            return self.archivo(AQUI / "index.html")
        if ruta == "lista.json":
            return self.manda(200, json.dumps(lista(), ensure_ascii=False).encode())
        if ruta.startswith("musica/") and "/" not in ruta[7:] and "\\" not in ruta:
            return self.archivo(MUSICA / ruta[7:])
        self.manda(404)

    do_HEAD = do_GET

    def archivo(self, a):
        tipo = TIPOS.get(a.suffix.lower())
        if not tipo or not a.is_file():
            return self.manda(404)
        total = a.stat().st_size
        ini, fin, codigo = 0, total - 1, 200
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if m and (m[1] or m[2]) and total:
            ini, fin = (int(m[1]), min(int(m[2] or fin), fin)) if m[1] else (max(0, total - int(m[2])), fin)
            if ini > fin:
                return self.manda(416, extra=[("Content-Range", f"bytes */{total}")])
            codigo = 206
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(fin - ini + 1 if total else 0))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        if codigo == 206:
            self.send_header("Content-Range", f"bytes {ini}-{fin}/{total}")
        self.end_headers()
        if self.command == "HEAD":
            return
        try:
            with a.open("rb") as f:
                f.seek(ini)
                falta = fin - ini + 1
                while falta > 0 and (b := f.read(min(262144, falta))):
                    self.wfile.write(b)
                    falta -= len(b)
        except (ConnectionError, OSError):
            self.close_connection = True

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not self.de_casa() or self.path != "/ajustes" or "application/json" not in self.headers.get("Content-Type", "") or n > 2_000_000:
            self.close_connection = True
            return self.manda(403)
        try:
            datos = json.loads(self.rfile.read(n))
            assert isinstance(datos, dict)
        except (ValueError, AssertionError):
            return self.manda(400)
        with candado:
            tmp = AJUSTES.with_suffix(".tmp")
            tmp.write_text(json.dumps(datos, ensure_ascii=False, indent=2), "utf-8")
            os.replace(tmp, AJUSTES)
        self.manda(200, b"{}")

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    MUSICA.mkdir(exist_ok=True)
    try:
        s = ThreadingHTTPServer(("127.0.0.1", PUERTO), Radio)
    except OSError:
        sys.exit(f"El puerto {PUERTO} está ocupado. Cierra la otra ventana o usa: python radio.py 5180")
    s.daemon_threads = True
    print(f"Huacal Radio encendida, con {len(lista()['canciones'])} canciones.\n\n  Panel: http://127.0.0.1:{PUERTO}/\n  OBS:   http://127.0.0.1:{PUERTO}/?aire\n\nDeja esta ventana abierta. Para apagar, Ctrl + C.")
    threading.Timer(.8, webbrowser.open, [f"http://127.0.0.1:{PUERTO}/"]).start()
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass
