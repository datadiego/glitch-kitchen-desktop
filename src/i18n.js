const I18N = {
  en: {
    'app.title': 'glitch-kitchen',
    'note.placeholder': 'Write a note...',
    'ui.add_color': '+ Add Color',
    'ui.manual_mode': 'Switch to manual input',
    'ui.sliders_mode': 'Switch to sliders',
    'menu.settings': 'Settings',
    'menu.save': 'Save',
    'menu.load': 'Load',
    'menu.save_pipelines': 'Save Pipelines',
    'menu.load_pipelines': 'Load Pipelines',
    'settings.title': 'Settings',
    'settings.theme': 'Theme',
    'settings.language': 'Language',
    'settings.pipelines_dir': 'Pipelines directory',
    'settings.choose': 'Choose',
    'settings.clear': 'Clear',
    'settings.default_pipelines_dir': 'Default (app pipelines folder)',
    'settings.auto_bake': 'Auto Bake',
    'settings.sound': 'Sound',
    'settings.im_threads': 'ImageMagick threads',
    'settings.beep_volume': 'Beep volume',
    'settings.desktop_notifications': 'Desktop notification',
    'settings.close': 'Close',
    'search.placeholder': 'Search operations...',
    'pipelines.load': 'Load Pipeline',
    'pipelines.add': '+ Add Pipeline',
    'pipelines.drop_hint': 'Drag operations here or double-click',
    'input.upload': 'Upload Image',
    'input.use_output': 'Use Output as Input',
    'output.hint': 'Output will appear here',
    'output.save_as': 'Save as...',
    'bake': 'Bake!',
    'bake.baking': 'Baking...',
    'bake.stop': 'Stop',
    'bake.cancelled': 'Cancelled.',
    'bake.error': 'Error: {msg}',
    'bake.ready': 'ready!',
    'bake.baking_title': 'baking...',
    'progress.processing_image': 'Processing image {n}/{total}',
    'progress.starting': 'Starting',
    'progress.done': 'Done',
    'progress.creating_animation': 'Creating animation',
    'progress.processing_frames': 'Processing animation frames',
    'notify.complete_title': 'Bake complete',
    'notify.complete_body': 'Your image is ready.',
    'notify.complete_multi_body': '{n} images are ready.',
    'notify.failed_title': 'Bake failed',
    'notify.failed_body': 'There was an error while processing the image.',
    'modal.settings_aria': 'Settings',
    'lang.en': 'English',
    'lang.es': 'Español',
  },
  es: {
    'app.title': 'glitch-kitchen',
    'menu.settings': 'Ajustes',
    'menu.save': 'Guardar',
    'menu.load': 'Cargar',
    'menu.save_pipelines': 'Guardar pipelines',
    'menu.load_pipelines': 'Cargar pipelines',
    'settings.title': 'Ajustes',
    'settings.theme': 'Tema',
    'settings.language': 'Idioma',
    'settings.pipelines_dir': 'Directorio de pipelines',
    'settings.choose': 'Elegir',
    'settings.clear': 'Limpiar',
    'settings.default_pipelines_dir': 'Por defecto (carpeta de pipelines de la app)',
    'settings.auto_bake': 'Bake automático',
    'settings.sound': 'Sonido',
    'settings.im_threads': 'Hilos de ImageMagick',
    'settings.beep_volume': 'Volumen del sonido',
    'settings.desktop_notifications': 'Notificación de escritorio',
    'settings.close': 'Cerrar',
    'search.placeholder': 'Buscar operaciones...',
    'pipelines.load': 'Cargar pipeline',
    'pipelines.add': '+ Añadir pipeline',
    'pipelines.drop_hint': 'Arrastra operaciones aquí o haz doble clic',
    'input.upload': 'Subir imagen',
    'input.use_output': 'Usar resultado como entrada',
    'output.hint': 'El resultado aparecerá aquí',
    'output.save_as': 'Guardar como...',
    'bake': 'Bake!',
    'bake.baking': 'Procesando...',
    'bake.stop': 'Parar',
    'bake.cancelled': 'Cancelado.',
    'bake.error': 'Error: {msg}',
    'bake.ready': '¡listo!',
    'bake.baking_title': 'procesando...',
    'progress.processing_image': 'Procesando imagen {n}/{total}',
    'progress.starting': 'Iniciando',
    'progress.done': 'Listo',
    'progress.creating_animation': 'Creando animación',
    'progress.processing_frames': 'Procesando frames de la animación',
    'notify.complete_title': 'Proceso completado',
    'notify.complete_body': 'Tu imagen está lista.',
    'notify.complete_multi_body': '{n} imágenes listas.',
    'notify.failed_title': 'Proceso fallido',
    'notify.failed_body': 'Hubo un error al procesar la imagen.',
    'modal.settings_aria': 'Ajustes',
    'lang.en': 'Inglés',
    'lang.es': 'Español',
    ops: {"seed": {"name": "Semilla", "description": "Fija la semilla aleatoria para resultados reproducibles", "args": {"value": "Semilla"}}, "note": {"name": "Nota", "description": "Una nota de texto (no afecta al procesado)", "args": {"text": "Nota"}}, "resize": {"name": "Redimensionar", "description": "Cambia las dimensiones de la imagen", "args": {"width": "Ancho (px)", "height": "Alto (px)", "interpolate": "Interpolación", "filter": "Filtro"}}, "scale": {"name": "Escalar", "description": "Escala la imagen por porcentaje (rápido, sin filtro)", "args": {"scale": "%"}}, "rotate": {"name": "Rotar", "description": "Rota la imagen por grados", "args": {"degrees": "Grados"}}, "quality": {"name": "Calidad", "description": "Define el nivel de calidad de compresión", "args": {"value": "Valor"}}, "saturate": {"name": "Saturación", "description": "Ajusta la saturación de color", "args": {"amount": "Cantidad"}}, "dither": {"name": "Tramado", "description": "Aplica efecto de tramado (dither)", "args": {"method": "Método", "levels": "Niveles"}}, "posterize": {"name": "Posterizar", "description": "Reduce la paleta de colores", "args": {"levels": "Niveles"}}, "threshold": {"name": "Umbral", "description": "Aplica umbral blanco/negro", "args": {"value": "Valor"}}, "normalize": {"name": "Normalizar", "description": "Normaliza el contraste de la imagen", "args": {}}, "gamma": {"name": "Gamma", "description": "Ajusta la corrección gamma", "args": {"value": "Valor"}}, "level": {"name": "Niveles", "description": "Ajusta puntos de negro/blanco", "args": {"black": "Negro", "white": "Blanco", "gamma": "Gamma"}}, "quantize": {"name": "Cuantizar", "description": "Reduce la paleta de colores", "args": {"colors": "Colores", "pattern": "Dither"}}, "grayscale": {"name": "Escala de grises", "description": "Convierte a escala de grises", "args": {"method": "Método"}}, "blur": {"name": "Desenfoque", "description": "Aplica desenfoque gaussiano", "args": {"radius": "Radio"}}, "sharpen": {"name": "Enfocar", "description": "Enfoca la imagen", "args": {"radius": "Radio"}}, "spread": {"name": "Dispersar", "description": "Desplaza píxeles aleatoriamente", "args": {"amount": "Cantidad"}}, "noise": {"name": "Ruido", "description": "Añade ruido aleatorio", "args": {"type": "Tipo", "amount": "Cantidad", "high": "Alto"}}, "shade": {"name": "Sombreado", "description": "Aplica efecto de sombreado 3D", "args": {"azimuth": "Azimut", "elevation": "Elevación"}}, "swirl": {"name": "Remolino", "description": "Remolina píxeles alrededor del centro", "args": {"degrees": "Grados"}}, "wave": {"name": "Onda", "description": "Aplica onda sinusoidal", "args": {"amplitude": "Amplitud", "wavelength": "Longitud de onda"}}, "solarize": {"name": "Solarizar", "description": "Efecto de solarización", "args": {"threshold": "Umbral"}}, "monochrome": {"name": "Monocromo", "description": "Aplica umbral monocromo", "args": {}}, "negate": {"name": "Negativo", "description": "Invierte los colores", "args": {}}, "flip": {"name": "Voltear V", "description": "Voltea la imagen verticalmente", "args": {}}, "shift-rgb": {"name": "Desplazar (RGB)", "description": "Desplaza canales RGB", "args": {"redX": "Rojo X", "redY": "Rojo Y", "greenX": "Verde X", "greenY": "Verde Y", "blueX": "Azul X", "blueY": "Azul Y"}}, "shift-cmyk": {"name": "Desplazar (CMYK)", "description": "Desplaza canales CMYK", "args": {"cyanX": "Cian X", "cyanY": "Cian Y", "magentaX": "Magenta X", "magentaY": "Magenta Y", "yellowX": "Amarillo X", "yellowY": "Amarillo Y", "blackX": "Negro X", "blackY": "Negro Y"}}, "shift-ycbcr": {"name": "Desplazar (YCbCr)", "description": "Desplaza canales YCbCr", "args": {"yX": "Y (Luma) X", "yY": "Y (Luma) Y", "cbX": "Cb X", "cbY": "Cb Y", "crX": "Cr X", "crY": "Cr Y"}}, "flop": {"name": "Voltear H", "description": "Voltea la imagen horizontalmente", "args": {}}, "implode": {"name": "Implosionar", "description": "Implosiona o explota píxeles hacia/desde el centro", "args": {"amount": "Cantidad"}}, "roll": {"name": "Desplazar lienzo", "description": "Desplaza la imagen horizontal y verticalmente", "args": {"x": "Desplazamiento X", "y": "Desplazamiento Y"}}, "attenuate": {"name": "Atenuar", "description": "Atenúa ruido o intensidad de la imagen", "args": {"noise": "Ruido", "amount": "Cantidad"}}, "shear": {"name": "Inclinar", "description": "Inclina la imagen en los ejes X e Y", "args": {"x": "Grados X", "y": "Grados Y"}}, "tint": {"name": "Tinte", "description": "Aplica un tinte de color a la imagen", "args": {"color": "Color", "amount": "Cantidad (%)"}}, "modulate": {"name": "Modular", "description": "Ajusta brillo, saturación y tono", "args": {"brightness": "Brillo (%)", "saturation": "Saturación (%)", "hue": "Tono"}}, "contrast": {"name": "Contraste", "description": "Ajusta el contraste de la imagen", "args": {"value": "Cantidad"}}, "remap": {"name": "Remapear", "description": "Remapea colores a una paleta", "args": {"palette": "Paleta", "dither": "Dither"}}, "animate": {"name": "Animar GIF", "description": "Crea un GIF animado a partir de las imágenes de entrada", "args": {"delay": "Retardo de frame (cs)", "infinite": "Bucle"}}, "convert-jpg": {"name": "Convertir JPG", "description": "Exporta como JPEG con opciones de formato", "args": {"quality": "Calidad", "sampling": "Muestreo", "dct": "Método DCT", "smooth": "Suavizado", "interlace": "Entrelazado", "strip": "Quitar metadatos", "flatten": "Aplanar alpha", "background": "Fondo"}}, "convert-webp": {"name": "Convertir WebP", "description": "Exporta como WebP con opciones de compresión", "args": {"quality": "Calidad", "method": "Método", "lossless": "Sin pérdida", "preset": "Preset", "alpha_quality": "Calidad alpha", "strip": "Quitar metadatos"}}, "convert-png": {"name": "Convertir PNG", "description": "Exporta como PNG (opcionalmente con paleta/destructivo)", "args": {"palette_colors": "Colores de paleta (0=off)", "dither": "Dither", "png_quality": "Calidad PNG (compresión)", "strip": "Quitar metadatos"}}, "convert-gif": {"name": "Convertir GIF", "description": "Exporta como GIF con opciones de paleta", "args": {"colors": "Colores", "dither": "Dither", "strip": "Quitar metadatos"}}}
  }
};

let currentLang = localStorage.getItem('gk-lang') || 'en';

function t(key, vars = {}) {
  const dict = I18N[currentLang] || I18N.en;
  let str = dict[key] ?? I18N.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

function setLanguage(lang) {
  if (!I18N[lang]) lang = 'en';
  currentLang = lang;
  localStorage.setItem('gk-lang', lang);
  applyI18n();
}

function applyI18n() {
  document.documentElement.lang = currentLang;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    if (el.id === 'bake-btn' && el.classList.contains('loading')) return;
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll('[data-i18n-aria]').forEach(el => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.dataset.i18nTitle);
  });
  // update select options that are language labels
  const langSelect = document.getElementById('language-select');
  if (langSelect) {
    Array.from(langSelect.options).forEach(opt => {
      const key = `lang.${opt.value}`;
      if (I18N.en[key]) opt.textContent = t(key);
    });
  }
}

function tOpName(id, fallback) {
  const dict = I18N[currentLang] || {};
  return dict.ops?.[id]?.name || fallback || id;
}
function tOpDesc(id, fallback) {
  const dict = I18N[currentLang] || {};
  return dict.ops?.[id]?.description || fallback || '';
}
function tArgLabel(opId, argName, fallback) {
  const dict = I18N[currentLang] || {};
  return dict.ops?.[opId]?.args?.[argName] || fallback || argName;
}

window.I18N = I18N;
window.t = t;
window.setLanguage = setLanguage;
window.applyI18n = applyI18n;
window.getCurrentLang = () => currentLang;
window.tOpName = tOpName;
window.tOpDesc = tOpDesc;
window.tArgLabel = tArgLabel;
