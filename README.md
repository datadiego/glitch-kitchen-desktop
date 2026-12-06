# Glitch Kitchen (Desktop)

Aplicación de escritorio nativa (Tauri + Rust) para encadenar efectos de imagen con ImageMagick, sin servidor backend.

Mantiene todas las funciones del proyecto original:
- Pipelines con drag & drop, reordenado, repetición y renombrado
- Todas las operaciones (resize, scale, rotate, sampling, quality, format, saturate, modulate, contrast, dither, posterize, threshold, normalize, gamma, level, quantize, grayscale, blur, sharpen, spread, noise, shade, swirl, wave, solarize, monochrome, negate, flip/flop, shift RGB/CMYK/YCbCr, implode, roll, attenuate, shear, tint, remap, animate GIF)
- Valores aleatorios `min:max`
- Procesado de múltiples imágenes y GIFs animados
- Carga de presets, exportar/importar pipelines JSON
- Exportar script bash (`glitch-kitchen.sh`)
- Usar salida como entrada, descarga de resultados

## Requisitos

- [Rust](https://rustup.rs/)
- [ImageMagick](https://imagemagick.org/) (`magick` en PATH)
- Dependencias de sistema de Tauri v2 (Linux): webkit2gtk, gtk3, libsoup, etc.
  - Debian/Ubuntu: `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`

## Desarrollo

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Estructura

- `src/` UI estática (HTML/CSS/JS) adaptada para llamar a comandos Tauri
- `src-tauri/src/lib.rs` lógica en Rust (operaciones, construcción de comandos ImageMagick, procesado de imágenes/GIFs, presets, generación de script)
- `src-tauri/pipelines/` presets incluidos

## Notas

- No hay backend HTTP: la UI invoca comandos Rust vía Tauri (`invoke`).
- El procesado se ejecuta localmente con `magick`.
- Los archivos temporales se guardan en el directorio temporal del sistema (`glitch-kitchen/`).
