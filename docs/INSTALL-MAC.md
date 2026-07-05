# Instalar Bonsai Lavandería en Mac (modo navegador, sin Electron)

Guía para correr la app en una **MacBook Air 2017 / macOS Monterey (12)** usando el
servidor local + navegador, con impresión térmica por CUPS. El código de Windows/Electron
no se toca: la app detecta sola el sistema y muestra el modo en la barra superior
(**“macOS · Navegador”** o **“Windows · App”**).

> Versión recomendada: **macOS Monterey (12)**, que es el máximo del Air 2017. Con
> Monterey puedes usar **Node 20** sin trucos. Si por algo siguieras en **Mojave (10.14)**,
> usa **Node 16** (Node 18+ pide macOS 10.15).

---

## 1. Herramientas de compilación (para `better-sqlite3`)

`better-sqlite3` es un módulo nativo: se **recompila** en la Mac. Necesita las Xcode
Command Line Tools.

```bash
# ¿Ya están instaladas? Si imprime una ruta, sí.
xcode-select -p

# Si NO están (o el comando falla), instálalas (abre un instalador gráfico):
xcode-select --install
```

Verifica que haya compilador y Python 3 (node-gyp los usa):

```bash
clang --version      # debe responder
python3 --version    # si falta, instálalo (ver nota al final)
```

## 2. Instalar Node (vía nvm, para fijar la versión)

```bash
# Instalar nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
# Cierra y reabre la Terminal, o:
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

# En Monterey usa Node 20 (recomendado)
nvm install 20
nvm use 20
node -v        # v20.x
# (Solo si siguieras en Mojave: usa `nvm install 16` en su lugar)
```

## 3. Copiar el proyecto y compilar dependencias

```bash
cd ~/Bonsai-Lavanderia        # donde hayas copiado la carpeta

# Instala dependencias. Compila better-sqlite3 contra tu Node.
npm install

# Si better-sqlite3 quedó compilado para otra versión, fuérzalo:
npm rebuild better-sqlite3
```

Si `npm install` falla al compilar `better-sqlite3`, copia aquí el error: el motivo casi
siempre es Xcode CLT, Python 3, o que esa versión de Node no es compatible.

## 4. Arrancar la app

```bash
npm run server
# -> Bonsai Lavandería server escuchando en http://127.0.0.1:4178
```

Abre **Google Chrome** (recomendado sobre Safari por el escáner de QR de la cámara) en:

```
http://127.0.0.1:4178
```

La barra superior debe mostrar el chip **“macOS · Navegador”** en ámbar.

## 5. Instalar la miniprinter térmica (genérica 58/80mm) en CUPS

Se agrega **una sola vez** como cola **Raw** (sin driver: la app ya genera los bytes
ESC/POS, con QR nativo y corte).

```bash
# 1) Conecta la miniprinter por USB y enciéndela. Busca su URI:
lpinfo -v
#   ...busca una línea tipo:  direct usb://Unknown/Printer?serial=...

# 2) Crea la cola "Termica" en modo raw:
lpadmin -p Termica -E -v "usb://...lo-que-salió-arriba..." -m raw

# 3) Verifica:
lpstat -e        # debe listar: Termica
```

Alternativa gráfica: abre `http://localhost:631` → **Administration → Add Printer**,
elige el dispositivo USB y como modelo selecciona **Raw / Generic Raw Queue**.

## 6. Conectar la impresora en la app

1. En la app: **Configuración → Miniprinter**.
2. En **Impresora** elige `Termica` (sale de CUPS automáticamente).
3. Modo de impresión: **Térmica ESC/POS (directo + QR)**.
4. **Guardar configuración** → **Imprimir prueba**. Debe salir el ticket con QR y cortar.

El botón **“Refrescar / Cómo instalar”** en esa pantalla repite estos pasos por si
cambias de impresora.

---

## Notas / solución de problemas

- **Python 3 falta:** instálalo desde python.org (instalador de Mojave) o con Homebrew
  (`/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`
  y luego `brew install python@3.11`).
- **`lp` no imprime nada:** revisa que la cola no esté en pausa: `cupsenable Termica`
  y `lpstat -p Termica`. Manda una prueba cruda: `printf '\x1b@Hola\n\n\n' | lp -d Termica -o raw`.
- **La cámara (QR) no abre en Salida:** usa Chrome; `127.0.0.1`/`localhost` cuenta como
  contexto seguro, así que no necesitas HTTPS.
- **Quieres dejar de pelear con Mojave:** la Air 2017 sube oficialmente a **macOS
  Monterey (12)**, gratis. Ahí puedes usar Node 18/20 sin trucos (la impresión por CUPS
  es idéntica).
- **Respaldos:** “Elegir carpeta” de respaldo solo funciona en la app de escritorio
  (Windows/Electron). En navegador, los respaldos van a la carpeta de datos por defecto;
  usa **Exportar copia** para sacar un `.blav` a un USB.
