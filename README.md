# Glitch Kitchen

![](./example.png)

Suite de procesado de imágenes inspirado en [Cyberchef](https://github.com/gchq/cyberchef) para encadenar efectos de imágenes y modificaciones.

## Stack

- Tauri + Rust
- Imagemagick CLI
- HTML+CSS+Dragula

## Instalación

> Requisito: instala [ImageMagick](https://imagemagick.org/) (la app lo usa para procesar imágenes).

### Fedora (AppImage)

```bash
sudo dnf install -y ImageMagick curl
URL=$(curl -s "https://api.github.com/repos/datadiego/glitch-kitchen-desktop/releases/latest" | grep browser_download_url | grep -i appimage | head -n 1 | cut -d '"' -f 4)
curl -L -o Glitch.Kitchen.AppImage "$URL"
chmod +x Glitch.Kitchen.AppImage
./Glitch.Kitchen.AppImage
```

### Debian / Ubuntu (.deb)

```bash
sudo apt install -y imagemagick curl
URL=$(curl -s "https://api.github.com/repos/datadiego/glitch-kitchen-desktop/releases/latest" | grep browser_download_url | grep '.deb' | head -n 1 | cut -d '"' -f 4)
curl -L -o glitch-kitchen.deb "$URL"
sudo apt install -y ./glitch-kitchen.deb
```

### Arch Linux (AppImage)

```bash
sudo pacman -S --needed imagemagick curl
URL=$(curl -s "https://api.github.com/repos/datadiego/glitch-kitchen-desktop/releases/latest" | grep browser_download_url | grep -i appimage | head -n 1 | cut -d '"' -f 4)
curl -L -o Glitch.Kitchen.AppImage "$URL"
chmod +x Glitch.Kitchen.AppImage
./Glitch.Kitchen.AppImage
```

### Windows (PowerShell)

```powershell
winget install ImageMagick.ImageMagick
$release = Invoke-RestMethod "https://api.github.com/repos/datadiego/glitch-kitchen-desktop/releases/latest"
$asset = $release.assets | Where-Object { $_.name -match '\.msi$|\.exe$' } | Select-Object -First 1
Invoke-WebRequest $asset.browser_download_url -OutFile $asset.name
Start-Process .\$($asset.name)
```

> También puedes descargar manualmente desde [Releases](../../releases/latest).

## Desarrollo

Requisitos comunes:
- [Rust](https://rustup.rs/) (incluye `cargo`)
- Node.js + npm (o Bun)
- [ImageMagick](https://imagemagick.org/) (`magick` en PATH)
- Dependencias de sistema de Tauri v2

### Fedora

```bash
sudo dnf install -y \
  webkit2gtk4.1-devel gtk3-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libsoup3-devel \
  javascriptcoregtk4.1-devel gcc gcc-c++ make ImageMagick nodejs npm

# Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### Ubuntu / Debian

```bash
sudo apt install -y \
  libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev \
  libsoup-3.0-dev libjavascriptcoregtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev imagemagick nodejs npm

# Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### Arch Linux

```bash
sudo pacman -S --needed \
  webkit2gtk-4.1 base-devel curl wget file openssl \
  appmenu-gtk-module libappindicator-gtk3 librsvg libsoup3 imagemagick nodejs npm

# Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### Ejecutar en desarrollo

```bash
npm install
npm run dev
```

> También puedes usar `bun install` / `bun run dev`.

## Uso

En el panel de la izquierda tienes diferentes **operaciones**, son los efectos y modificaciones que puedes realizar a tu imagen.

Arrastra tu operacion al **pipeline**, haz click en **Bake!** y obtendrás tu imagen procesada.

Puedes añadir multiples operadores al pipeline y se ejecutarán en ese orden. Reordenalos arrastrandolos dentro del pipeline.

Puedes añadir más pipelines, renombrarlos y reordenarlos. Cada pipeline tiene un modificador de **repeat** que repetirá *n* veces todo el pipeline antes de pasar al siguiente, esto es perfecto para efectos de feedback agresivos.

Exporta todos los pipelines como un json para poder tenerlo disponible en otra ocasión o compartirlo con otros usuarios, o genera un script `bash` para poderlo ejecutar sin necesidad de **glitch-kitchen**.

## Desinstalación

### Fedora (AppImage)

```bash
rm -f ./Glitch.Kitchen.AppImage
```

### Debian / Ubuntu (.deb)

```bash
sudo apt remove -y glitch-kitchen-desktop
```

### Arch Linux (AppImage)

```bash
rm -f ./Glitch.Kitchen.AppImage
```

### Windows

```powershell
winget uninstall Glitch.Kitchen
```

> Si lo instalaste manualmente, elimina también el acceso directo que hayas creado. El nombre del paquete en Windows puede variar; también puedes desinstalarlo desde "Agregar o quitar programas".
