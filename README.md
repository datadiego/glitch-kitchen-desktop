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
