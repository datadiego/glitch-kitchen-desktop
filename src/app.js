const invoke = (...args) => window.__TAURI__.core.invoke(...args);
const convertFileSrc = (p) => window.__TAURI__.core.convertFileSrc(p);

async function setImageSrc(img, path) {
  try {
    const bytes = await invoke('read_image_bytes', { path });
    const ext = (path.split('.').pop() || 'png').toLowerCase();
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
      : ext === 'gif' ? 'image/gif'
      : ext === 'webp' ? 'image/webp'
      : 'image/png';
    const oldUrl = img.dataset.blobUrl;
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
    img.dataset.blobUrl = url;
    img.src = url;
  } catch (e) {
    console.error('Failed to load image preview:', e, path);
    try { img.src = convertFileSrc(path); } catch (_) {}
  }
}

let pipelines = [];
let inputFilenames = [];
let inputPaths = [];
let outputPaths = [];
let dragulaInstances = [];
let clientId = 'local';
let clientReportingClosed = false;

let measureEl = null;

function autosizeInput(input) {
  if (!input || input.tagName !== 'INPUT' || ['range', 'color', 'checkbox', 'file', 'radio'].includes(input.type)) return;

  if (!measureEl) {
    measureEl = document.createElement('span');
    measureEl.setAttribute('aria-hidden', 'true');
    measureEl.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;white-space:pre;';
    document.body.appendChild(measureEl);
  }

  const style = getComputedStyle(input);
  measureEl.style.fontFamily = style.fontFamily;
  measureEl.style.fontSize = style.fontSize;
  measureEl.style.fontWeight = style.fontWeight;
  measureEl.style.fontStyle = style.fontStyle;
  measureEl.style.letterSpacing = style.letterSpacing;

  const fontSize = parseFloat(style.fontSize) || 14;
  const text = input.value || input.placeholder || '';

  measureEl.textContent = text;
  let textWidth = measureEl.offsetWidth || text.length * fontSize * 0.6;

  measureEl.textContent = '0000';
  textWidth = Math.max(textWidth, measureEl.offsetWidth || 4 * fontSize * 0.6);

  let chrome = (parseFloat(style.paddingLeft) || 0)
    + (parseFloat(style.paddingRight) || 0)
    + (parseFloat(style.borderLeftWidth) || 0)
    + (parseFloat(style.borderRightWidth) || 0)
    + 4;
  if (input.type === 'number') chrome += 20;

  input.style.width = Math.ceil(textWidth + chrome) + 'px';
}

function autosizeTextarea(el) {
  if (!el || el.tagName !== 'TEXTAREA') return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

async function initClient() {
  // No-op in desktop mode (no backend session)
}

async function pingClient() {
  // No-op in desktop mode
}

async function loadOperations() {
  try {
    operations = await invoke('get_operations');
    renderOperations();
  } catch (err) {
    console.error('Failed to load operations:', err);
  }
}

function addPipeline() {
  const pipeline = {
    id: Date.now(),
    name: `Pipeline ${pipelines.length + 1}`,
    repeat: 1,
    recipe: []
  };
  pipelines.push(pipeline);
  renderPipelines();
  updateBakeButton();
  triggerAutoBake();
}

function removePipeline(id) {
  pipelines = pipelines.filter(p => p.id !== id);
  renderPipelines();
  updateBakeButton();
  triggerAutoBake();
}

function renderPipelines() {
  const container = document.getElementById('pipelines-container');
  
  if (pipelines.length === 0) {
    container.innerHTML = '<div class="pipeline-hint">Click "Add Pipeline" to create your first pipeline</div>';
    return;
  }
  
  container.innerHTML = pipelines.map(pipeline => `
    <div class="pipeline" data-id="${pipeline.id}" data-dragula-handled="false">
      <div class="pipeline-header">
        <input type="text" value="${pipeline.name}" data-pipeline="${pipeline.id}" class="pipeline-name-input" spellcheck="false">
        <span class="repeat-inline">
          <span>Repeat:</span>
          <input type="number" value="${pipeline.repeat}" data-pipeline="${pipeline.id}" class="pipeline-repeat-input" min="1" max="100">
        </span>
        <div class="pipeline-actions">
          <button class="clear-pipeline" data-pipeline="${pipeline.id}">Clear</button>
          <button class="remove-pipeline" data-pipeline="${pipeline.id}">×</button>
        </div>
      </div>
      <div class="recipe-dropzone" data-pipeline="${pipeline.id}">
        ${pipeline.recipe.length === 0 
          ? `<div class="recipe-hint">${window.t ? t('pipelines.drop_hint') : 'Drag operations here or double-click'}</div>`
          : pipeline.recipe.map((item, index) => renderRecipeStep(item, index, pipeline.id)).join('')
        }
      </div>
    </div>
  `).join('');
  
  container.querySelectorAll('.pipeline-name-input').forEach(input => {
    input.addEventListener('change', (e) => {
      const id = parseInt(e.target.dataset.pipeline);
      const pipeline = pipelines.find(p => p.id === id);
      if (pipeline) pipeline.name = e.target.value;
    });
  });
  
  container.querySelectorAll('.pipeline-repeat-input').forEach(input => {
    autosizeInput(input);
    input.addEventListener('input', () => autosizeInput(input));
    input.addEventListener('change', (e) => {
      const id = parseInt(e.target.dataset.pipeline);
      const pipeline = pipelines.find(p => p.id === id);
      if (pipeline) pipeline.repeat = parseInt(e.target.value) || 1;
      autosizeInput(e.target);
      triggerAutoBake();
    });
  });
  
  container.querySelectorAll('.clear-pipeline').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = parseInt(e.target.dataset.pipeline);
      const pipeline = pipelines.find(p => p.id === id);
      if (pipeline) {
        pipeline.recipe = [];
        renderPipelines();
        updateBakeButton();
        triggerAutoBake();
      }
    });
  });
  
  container.querySelectorAll('.remove-pipeline').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = parseInt(e.target.dataset.pipeline);
      removePipeline(id);
    });
  });
  
  setupDragula();
  setupRecipeStepEvents();
}

function renderRecipeStep(item, index, pipelineId) {
  const op = operations.find(o => o.id === item.id);
  if (!op) return '';
  
  const colorsArg = op.args.find(arg => arg.type === 'colors');
  const otherArgs = op.args.filter(arg => arg.type !== 'colors');
  
  const opName = window.tOpName ? tOpName(op.id, op.name) : op.name;
  const hasRangeArgs = otherArgs.some(a => a.type === 'range');
  const manualRanges = !!item.manualRanges;
  return `
    <div class="recipe-step" data-index="${index}" data-pipeline="${pipelineId}">
      <div class="recipe-step-left">
        <div class="recipe-step-head">
          <span class="recipe-step-num">${index + 1}</span>
          <span class="recipe-step-name">${opName}</span>
        </div>
        ${hasRangeArgs ? `<button class="range-mode-btn ${manualRanges ? 'active' : ''}" data-index="${index}" data-pipeline="${pipelineId}" title="${manualRanges ? (window.t ? t('ui.sliders_mode') : 'Switch to sliders') : (window.t ? t('ui.manual_mode') : 'Switch to manual input')}">${manualRanges ? 'Aa' : '◫'}</button>` : ''}
      </div>
      <div class="recipe-step-args">
        ${otherArgs.map(arg => {
          const hideLabel = otherArgs.length === 1 && arg.label.trim().toLowerCase() === op.name.trim().toLowerCase();
          const useManual = manualRanges && arg.type === 'range';
          return `
          <div class="arg-inline ${useManual ? 'arg-inline-manual' : ''}">
            ${hideLabel ? '' : `<label>${(window.tArgLabel ? tArgLabel(op.id, arg.name, arg.label) : arg.label)}:</label>`}
            ${arg.type === 'select' 
              ? `<select name="${arg.name}" data-index="${index}" data-pipeline="${pipelineId}">
                  ${arg.options.map(opt => `<option value="${opt}" ${item.args[arg.name] === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                 </select>`
              : (arg.type === 'range' && !useManual)
                ? (() => {
                    const raw = item.args[arg.name];
                    const num = typeof raw === 'number' ? raw : parseFloat(String(raw));
                    const sliderVal = Number.isFinite(num) ? Math.min(arg.max, Math.max(arg.min, num)) : arg.default ?? arg.min;
                    return `<input type="range" name="${arg.name}" data-index="${index}" data-pipeline="${pipelineId}" 
                    value="${sliderVal}" min="${arg.min}" max="${arg.max}" step="1" />
                    <span class="range-value">${raw ?? sliderVal}</span>`;
                  })()
                : arg.type === 'textarea'
                  ? `<textarea name="${arg.name}" data-index="${index}" data-pipeline="${pipelineId}" rows="1" placeholder="${window.t ? t('note.placeholder') : 'Write a note...'}">${String(item.args[arg.name] ?? '')}</textarea>`
                  : `<input type="text" name="${arg.name}" data-index="${index}" data-pipeline="${pipelineId}" 
                    value="${item.args[arg.name] ?? ''}" 
                    placeholder="${arg.min !== undefined ? `${arg.min}:${arg.max} or ${arg.min}..${arg.max}` : 'min:max'}"
                    autocomplete="off" />`
            }
          </div>
        `;
        }).join('')}
        ${colorsArg ? (() => {
          const colors = Array.isArray(item.args[colorsArg.name]) ? item.args[colorsArg.name] : [item.args[colorsArg.name] || '#FFFFFF'];
          const maxColors = colorsArg.maxColors || 16;
          return `
            <div class="arg-colors" data-index="${index}" data-pipeline="${pipelineId}" data-arg="${colorsArg.name}" data-max="${maxColors}">
              <label>${colorsArg.label}:</label>
              <div class="colors-row">
                <div class="colors-list">${colors.map((color, i) => `
                  <div class="color-item" data-color-index="${i}" draggable="true">
                    <input type="color" value="${color}" />
                    <button class="remove-color" type="button" ${colors.length <= 2 ? 'disabled' : ''}>×</button>
                  </div>
                `).join('')}</div>
                <button class="add-color-btn" type="button" ${colors.length >= maxColors ? 'disabled' : ''}>${window.t ? t('ui.add_color') : '+ Add Color'}</button>
              </div>
            </div>
          `;
        })() : ''}
      </div>
      <button class="recipe-step-remove" data-index="${index}" data-pipeline="${pipelineId}">×</button>
    </div>
  `;
}

let isReorderingPipelines = false;

function setupDragula() {
  dragulaInstances.forEach(d => d.destroy());
  dragulaInstances = [];
  
  const operationsList = document.getElementById('operations-list');
  const pipelinesContainer = document.getElementById('pipelines-container');
  const dropzones = document.querySelectorAll('.recipe-dropzone');
  
  const pipelineDrake = dragula([pipelinesContainer], {
    moves: (el, source, handle) => {
      return el.classList.contains('pipeline') && handle.closest('.pipeline-header') !== null;
    },
    accepts: (el, source, target) => {
      return target === pipelinesContainer;
    },
    revertOnSpill: true,
    ignoreInputText: true
  });
  
  pipelineDrake.on('drop', (el, target, source, sibling) => {
    if (!target || target !== pipelinesContainer) return;
    if (!el.classList.contains('pipeline')) return;
    
    if (isReorderingPipelines) return;
    isReorderingPipelines = true;
    
    setTimeout(() => {
      const pipelineElements = Array.from(pipelinesContainer.children).filter(c => c.classList.contains('pipeline'));
      const currentIds = pipelineElements.map(p => parseInt(p.dataset.id));
      
      if (JSON.stringify(currentIds) !== JSON.stringify(pipelines.map(p => p.id))) {
        const newOrder = currentIds
          .map(id => pipelines.find(p => p.id === id))
          .filter(Boolean);
        pipelines = newOrder;
        renderPipelines();
        triggerAutoBake();
      }
      isReorderingPipelines = false;
    }, 0);
  });
  
  const drake = dragula([operationsList, ...dropzones], {
    copy: (el, source) => source === operationsList,
    moves: (el, source, handle) => {
      if (el.classList.contains('pipeline')) return false;
      if (handle && handle.closest && handle.closest('input, select, textarea, button, .range-mode-btn')) return false;
      return true;
    },
    accepts: (el, source, target) => {
      if (!target) return false;
      return target === operationsList || target.classList.contains('recipe-dropzone');
    },
    copySortSource: false,
    revertOnSpill: true,
    ignoreInputText: true
  });
  
  drake.on('drop', (el, target, source, sibling) => {
    if (!target) return;
    
    if (target === operationsList) {
      if (source !== operationsList) {
        const pipelineId = parseInt(source.dataset.pipeline);
        const pipeline = pipelines.find(p => p.id === pipelineId);
        if (pipeline) {
          const opIndex = parseInt(el.dataset.index);
          pipeline.recipe.splice(opIndex, 1);
        }
        el.remove();
        renderPipelines();
        updateBakeButton();
        triggerAutoBake();
      }
      renderOperations();
      return;
    }
    
    const pipelineId = parseInt(target.dataset.pipeline);
    const pipeline = pipelines.find(p => p.id === pipelineId);
    if (!pipeline) return;
    
    const hint = target.querySelector('.recipe-hint');
    if (hint) hint.remove();
    
    const opId = el.dataset.id;
    
    if (source === operationsList) {
      if (!opId) return;
      
      const op = operations.find(o => o.id === opId);
      if (!op) return;
      
      const args = {};
      op.args.forEach(arg => {
        args[arg.name] = arg.default;
      });
      
      let toIndex = pipeline.recipe.length;
      
      if (sibling && sibling.classList && sibling.classList.contains('recipe-step')) {
        const steps = Array.from(target.children).filter(c => c.classList.contains('recipe-step'));
        toIndex = steps.indexOf(sibling);
      }
      
      pipeline.recipe.splice(toIndex, 0, { id: op.id, args });
      el.remove();
    } else {
      let movedItem = null;
      
      if (source.dataset.pipeline !== target.dataset.pipeline) {
        const sourcePipeline = pipelines.find(p => p.id === parseInt(source.dataset.pipeline));
        if (sourcePipeline) {
          const opIndex = parseInt(el.dataset.index);
          movedItem = sourcePipeline.recipe[opIndex];
          sourcePipeline.recipe.splice(opIndex, 1);
        }
      } else {
        const oldIndex = parseInt(el.dataset.index);
        movedItem = pipeline.recipe[oldIndex];
        pipeline.recipe.splice(oldIndex, 1);
      }
      
      if (movedItem) {
        let toIndex = pipeline.recipe.length;
        
        if (sibling && sibling.classList.contains('recipe-step')) {
          toIndex = parseInt(sibling.dataset.index);
        }
        
        pipeline.recipe.splice(toIndex, 0, movedItem);
      }
    }
    
    renderPipelines();
    updateBakeButton();
    triggerAutoBake();
  });
  
  dragulaInstances.push(pipelineDrake);
  dragulaInstances.push(drake);
}

function setupRecipeStepEvents() {
  document.querySelectorAll('.recipe-step-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const index = parseInt(e.target.dataset.index);
      const pipelineId = parseInt(e.target.dataset.pipeline);
      const pipeline = pipelines.find(p => p.id === pipelineId);
      if (pipeline) {
        pipeline.recipe.splice(index, 1);
        renderPipelines();
        updateBakeButton();
        triggerAutoBake();
      }
    });
  });

  document.querySelectorAll('.range-mode-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const index = parseInt(btn.dataset.index);
      const pipelineId = parseInt(btn.dataset.pipeline);
      const pipeline = pipelines.find(p => p.id === pipelineId);
      if (!pipeline || !pipeline.recipe[index]) return;
      pipeline.recipe[index].manualRanges = !pipeline.recipe[index].manualRanges;
      renderPipelines();
    });
  });
  
  document.querySelectorAll('.recipe-step-args input, .recipe-step-args select, .recipe-step-args textarea').forEach(input => {
    const handleChange = () => {
      const index = parseInt(input.dataset.index);
      const pipelineId = parseInt(input.dataset.pipeline);
      const pipeline = pipelines.find(p => p.id === pipelineId);
      if (!pipeline) return;
      
      const argName = input.name;
      const value = input.type === 'select' ? input.value : input.value;
      pipeline.recipe[index].args[argName] = value;
      
      clearTimeout(window.autoBakeTimer);
      window.autoBakeTimer = setTimeout(() => {
        triggerAutoBake();
      }, 300);
    };
    
    if (input.tagName !== 'TEXTAREA') autosizeInput(input);
    if (input.tagName === 'TEXTAREA') autosizeTextarea(input);

    input.addEventListener('change', handleChange);
    input.addEventListener('input', () => {
      handleChange();
      if (input.tagName !== 'TEXTAREA') autosizeInput(input);
      if (input.tagName === 'TEXTAREA') autosizeTextarea(input);
    });
  });
  
  document.querySelectorAll('input[type="range"]').forEach(input => {
    input.addEventListener('input', () => {
      const valueSpan = input.parentElement.querySelector('.range-value');
      if (valueSpan) {
        valueSpan.textContent = input.value;
      }
    });
  });
  
  document.querySelectorAll('.arg-colors').forEach(container => {
    const list = container.querySelector('.colors-list');
    if (!list) return;
    
    const index = parseInt(container.dataset.index);
    const pipelineId = parseInt(container.dataset.pipeline);
    const argName = container.dataset.arg;
    const maxColors = parseInt(container.dataset.max);
    
    container.addEventListener('click', (e) => {
      const pipeline = pipelines.find(p => p.id === pipelineId);
      if (!pipeline) return;
      
      const colors = [...pipeline.recipe[index].args[argName]];
      
      if (e.target.classList.contains('add-color-btn')) {
        if (colors.length < maxColors) {
          colors.push('#808080');
          pipeline.recipe[index].args[argName] = colors;
          renderColorItems(list, container, index, pipelineId, argName, maxColors);
          triggerAutoBake();
        }
      }
      
      if (e.target.classList.contains('remove-color')) {
        const item = e.target.closest('.color-item');
        const colorIndex = parseInt(item.dataset.colorIndex);
        if (colors.length > 2) {
          colors.splice(colorIndex, 1);
          pipeline.recipe[index].args[argName] = colors;
          renderColorItems(list, container, index, pipelineId, argName, maxColors);
          triggerAutoBake();
        }
      }
    });
    
    list.addEventListener('input', (e) => {
      if (e.target.type === 'color') {
        const pipeline = pipelines.find(p => p.id === pipelineId);
        if (!pipeline) return;
        
        const item = e.target.closest('.color-item');
        const colorIndex = parseInt(item.dataset.colorIndex);
        const colors = [...pipeline.recipe[index].args[argName]];
        colors[colorIndex] = e.target.value;
        pipeline.recipe[index].args[argName] = colors;
        
        clearTimeout(window.autoBakeTimer);
        window.autoBakeTimer = setTimeout(() => {
          triggerAutoBake();
        }, 300);
      }
    }, true);
  });
  
  setupColorsDragula();
}

let colorDragulaInstances = [];

function setupColorsDragula() {
  colorDragulaInstances.forEach(d => d.destroy());
  colorDragulaInstances = [];
  
  document.querySelectorAll('.colors-list').forEach(list => {
    const container = list.closest('.arg-colors');
    const index = parseInt(container.dataset.index);
    const pipelineId = parseInt(container.dataset.pipeline);
    const argName = container.dataset.arg;
    const maxColors = parseInt(container.dataset.max);
    
    const drake = dragula([list], {
      moves: (el, source, handle) => {
        return el.classList.contains('color-item');
      }
    });
    
    drake.on('drop', (el, target) => {
      const items = Array.from(target.querySelectorAll('.color-item'));
      const newColors = items.map(item => {
        const input = item.querySelector('input[type="color"]');
        return input ? input.value : '#FFFFFF';
      });
      
      const pipeline = pipelines.find(p => p.id === pipelineId);
      if (pipeline) {
        pipeline.recipe[index].args[argName] = newColors;
        renderColorItems(list, container, index, pipelineId, argName, maxColors);
        triggerAutoBake();
      }
    });
    
    colorDragulaInstances.push(drake);
  });
}

function renderColorItems(list, container, index, pipelineId, argName, maxColors) {
  const pipeline = pipelines.find(p => p.id === pipelineId);
  if (!pipeline) return;
  
  const colors = Array.isArray(pipeline.recipe[index].args[argName]) 
    ? pipeline.recipe[index].args[argName] 
    : [pipeline.recipe[index].args[argName] || '#FFFFFF'];
  
  list.innerHTML = colors.map((color, i) => `
    <div class="color-item" data-color-index="${i}" draggable="true">
      <input type="color" value="${color}" />
      <button class="remove-color" type="button" ${colors.length <= 2 ? 'disabled' : ''}>×</button>
    </div>
  `).join('');
}

function renderOperations() {
  const container = document.getElementById('operations-list');
  container.innerHTML = '';
  
  const searchTerm = document.getElementById('search').value.toLowerCase();
  
  operations
    .map(op => {
      const name = window.tOpName ? tOpName(op.id, op.name) : op.name;
      const desc = window.tOpDesc ? tOpDesc(op.id, op.description) : op.description;
      return { op, name, desc };
    })
    .filter(x => x.name.toLowerCase().includes(searchTerm) || x.op.name.toLowerCase().includes(searchTerm) || x.desc.toLowerCase().includes(searchTerm))
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach(({ op, name, desc }) => {
      const item = document.createElement('div');
      item.className = 'op-item';
      item.dataset.id = op.id;
      item.innerHTML = `
        <h4>${name}</h4>
        <p>${desc}</p>
      `;
      
      item.addEventListener('dblclick', () => {
        if (pipelines.length === 0) {
          addPipeline();
        }
        const pipeline = pipelines[pipelines.length - 1];
        const args = {};
        op.args.forEach(arg => {
          args[arg.name] = arg.default;
        });
        pipeline.recipe.push({ id: op.id, args });
        renderPipelines();
        updateBakeButton();
        triggerAutoBake();
      });
      
      container.appendChild(item);
    });
}

function addToRecipe(id) {
  const op = operations.find(o => o.id === id);
  if (!op) return;
  
  if (pipelines.length === 0) {
    addPipeline();
  }
  
  const pipeline = pipelines[pipelines.length - 1];
  const args = {};
  op.args.forEach(arg => {
    args[arg.name] = arg.default;
  });
  
  pipeline.recipe.push({ id: op.id, args });
  renderPipelines();
  updateBakeButton();
  triggerAutoBake();
}

function updateBakeButton() {
  const btn = document.getElementById('bake-btn');
  const hasOperations = pipelines.some(p => p.recipe.length > 0);
  btn.disabled = !hasOperations;
}

function updateOutputButtons() {
  const downloadBtn = document.getElementById('download-output-btn');
  const useOutputBtn = document.getElementById('use-output-as-input-btn');
  const hasOutput = outputPaths.length > 0;
  downloadBtn.disabled = !hasOutput;
  useOutputBtn.disabled = !hasOutput;
}

function translateProgressMessage(msg) {
  if (!msg || !window.t) return msg;
  if (msg === 'Starting') return t('progress.starting');
  if (msg === 'Done') return t('progress.done');
  if (msg === 'Creating animation') return t('progress.creating_animation');
  if (msg === 'Processing animation frames') return t('progress.processing_frames');
  let m = msg.match(/^Processing image (\d+)\/(\d+)$/);
  if (m) return t('progress.processing_image', {n: m[1], total: m[2]});
  m = msg.match(/^(\[.*?\] )?Repeat (\d+)\/(\d+)$/);
  if (m) return `${m[1] || ''}${(window.getCurrentLang && getCurrentLang()==='es') ? 'Repetición' : 'Repeat'} ${m[2]}/${m[3]}`;
  m = msg.match(/^GIF frame (\d+)\/(\d+)$/);
  if (m) return `${(window.getCurrentLang && getCurrentLang()==='es') ? 'Frame GIF' : 'GIF frame'} ${m[1]}/${m[2]}`;
  return msg;
}

function triggerAutoBake() {
  if (document.getElementById('auto-bake')?.checked && inputFilenames.length > 0 && pipelines.some(p => p.recipe.length > 0)) {
    bake();
  }
}

function getBeepVolume() {
  const el = document.getElementById('beep-volume');
  const v = el ? parseInt(el.value, 10) : 10;
  return Math.max(0, Math.min(100, Number.isFinite(v) ? v : 10)) / 100;
}

async function playNotificationSound() {
  if (!document.getElementById('sound-enabled')?.checked) return;
  try {
    await invoke('play_beep', { volume: getBeepVolume() });
  } catch (err) {
    console.log('Audio unavailable:', err);
  }
}

async function notifyBakeComplete(success, message) {
  if (!document.getElementById('notify-enabled')?.checked) return;
  try {
    const title = success
      ? (window.t ? t('notify.complete_title') : 'Bake complete')
      : (window.t ? t('notify.failed_title') : 'Bake failed');
    await invoke('send_notification', { title, body: message });
  } catch (err) {
    console.log('Notification unavailable:', err);
  }
}

let currentInput = null;

async function handleImageUpload(e) {
  const files = Array.from(e.target.files);
  if (files.length === 0) return;
  
  inputFilenames = [];
  inputPaths = [];
  
  const previewContainer = document.getElementById('input-preview');
  previewContainer.innerHTML = '<div class="multi-preview"></div>';
  const multiPreview = previewContainer.querySelector('.multi-preview');
  
  for (const file of files) {
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      const data = await invoke('upload_image', { name: file.name, bytes });
      inputFilenames.push(data.filename);
      inputPaths.push(data.path);

      const imgContainer = document.createElement('div');
      imgContainer.style.position = 'relative';
      imgContainer.classList.add('img-drag');

      const handle = document.createElement('span');
      handle.className = 'img-handle';
      handle.textContent = '⋮⋮';
      imgContainer.appendChild(handle);

      const img = document.createElement('img');
      await setImageSrc(img, data.path);
      img.alt = file.name;
      img.dataset.path = data.path;
      img.dataset.filename = data.filename;
      imgContainer.appendChild(img);
      
      multiPreview.appendChild(imgContainer);
    } catch (err) {
      console.error('Upload failed:', err);
    }
  }
  
  initImageReorder();
  updateBakeButton();
  triggerAutoBake();
}

function initImageReorder() {
  const multiPreview = document.querySelector('.multi-preview');
  if (!multiPreview) return;
  
  const existingDrake = dragulaInstances.find(d => d._el === multiPreview);
  if (existingDrake) {
    existingDrake.destroy();
    dragulaInstances = dragulaInstances.filter(d => d._el !== multiPreview);
  }
  
  const imgDrake = dragula([multiPreview], {
    accepts: () => true,
    revertOnSpill: true,
    direction: 'vertical'
  });
  
  imgDrake.on('drop', (el, target, source, sibling) => {
    const containers = Array.from(multiPreview.children);
    const newFilenames = [];
    const newPaths = [];
    
    containers.forEach(container => {
      const img = container.querySelector('img');
      if (img && img.dataset.filename && img.dataset.path) {
        newFilenames.push(img.dataset.filename);
        newPaths.push(img.dataset.path);
      }
    });
    
    inputFilenames = newFilenames;
    inputPaths = newPaths;
    
    triggerAutoBake();
  });
  
  dragulaInstances.push(imgDrake);
}

async function bake() {
  if (!pipelines.some(p => p.recipe.length > 0)) return;
  if (inputFilenames.length === 0) return;
  if (!clientId) return;
  
  const btn = document.getElementById('bake-btn');
  if (btn.disabled || btn.classList.contains('loading')) return;
  
  document.title = (window.t ? t('bake.baking_title') : 'baking...');
  const stopBtn = document.getElementById('stop-btn');
  if (stopBtn) { stopBtn.hidden = false; stopBtn.disabled = false; }
  const progressOverlay = document.getElementById('progress-overlay');
  const progressMsgEl = document.getElementById('progress-overlay-message');
  const progressFill = document.getElementById('progress-overlay-fill');
  const progressPctEl = document.getElementById('progress-overlay-percent');
  if (progressOverlay) progressOverlay.hidden = false;
  if (progressMsgEl) progressMsgEl.textContent = 'Starting';
  if (progressFill) progressFill.style.width = '0%';
  if (progressPctEl) progressPctEl.textContent = '0%';
  
  btn.disabled = true;
  btn.classList.add('loading');
  
  const downloadBtn = document.getElementById('download-output-btn');
  const useOutputBtn = document.getElementById('use-output-as-input-btn');
  downloadBtn.disabled = true;
  useOutputBtn.disabled = true;
  
  let randomStr = Math.random().toString(36).slice(2, 10);
  let progressMsg = (window.t ? t('bake.baking') : 'Baking...');
  let bakeBtnText = randomStr;
  btn.textContent = randomStr;
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*▓▒░⠁⠂⠃⠄⠅⠆⠇⠈⠉⠊⠋⠌⠍⠎⠏⠐⠑⠒⠓⠔⠕⠖⠗⠙⠚⠛⠜⠝⠞⠟⠠⠡⠢⠣⠤⠥⠦⠧⠨⠩⠪⠫⠬⠭⠮⠯⠰⠱⠲⠳⠴⠵⠶⠷⠸⠹⠺⠻⠼⠽⠾⠿┌┐└┘├┤┬┴┼═║╔╗╚╝╠╣╦╩╬╱╲╳';
  const interval = setInterval(() => {
    let next = randomStr.split('');
    const changes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < changes; i++) {
      const idx = Math.floor(Math.random() * next.length);
      next[idx] = chars[Math.floor(Math.random() * chars.length)];
    }
    randomStr = next.join('');
    // keep animating only when no real percent is being shown
    if (!String(bakeBtnText).match(/\d+%/)) btn.textContent = randomStr;
  }, 16);

  let unlistenProgress = null;
  try {
    if (window.__TAURI__?.event?.listen) {
      unlistenProgress = await window.__TAURI__.event.listen('process-progress', (event) => {
        const p = event.payload || {};
        const msg = p.message || 'Processing';
        const detailMsg = p.detailMessage || '';
        const moduleMsg = p.module || '';
        const hasDetail = Number(p.detailTotal || 0) > 0;
        const detailPct = hasDetail ? Math.max(0, Math.min(100, Number(p.detailPercent ?? 0))) : null;
        const overallPct = Number(p.total || 0) > 0
          ? Math.max(0, Math.min(100, Number(p.percent ?? Math.round((Number(p.done || 0) / Number(p.total || 1)) * 100))))
          : null;
        // Main line: only image progress
        const mainMsg = msg;
        // Second line: module + repeat/frame detail
        let subMsg = '';
        if (moduleMsg && detailMsg) subMsg = `${moduleMsg} · ${detailMsg}`;
        else subMsg = moduleMsg || detailMsg || '';
        progressMsg = subMsg ? `${mainMsg} - ${subMsg}` : mainMsg;
        const statusEl = document.getElementById('bake-status');
        if (statusEl) statusEl.textContent = progressMsg;

        const overlay = document.getElementById('progress-overlay');
        const msgEl = document.getElementById('progress-overlay-message');
        const fillEl = document.getElementById('progress-overlay-fill');
        const pctEl = document.getElementById('progress-overlay-percent');
        if (overlay) overlay.hidden = false;
        if (msgEl) msgEl.textContent = mainMsg;
        const shownPct = detailPct ?? overallPct;
        if (fillEl) fillEl.style.width = `${shownPct ?? 0}%`;
        if (pctEl) {
          if (hasDetail) pctEl.textContent = `${detailPct}% (${Number(p.detailDone||0)}/${Number(p.detailTotal||0)})`;
          else if (overallPct != null) pctEl.textContent = `${overallPct}%`;
          else pctEl.textContent = '...';
        }
        if (shownPct != null) {
          bakeBtnText = (window.t ? `${t('bake.baking').replace('...','').replace('…','').trim()} ${shownPct}%` : `Baking ${shownPct}%`);
          btn.textContent = bakeBtnText;
        }
      });
    }
  } catch (_) { /* progress listener optional */ }

  const outputEl = document.getElementById('output-preview');
  // keep previous output visible while baking (progress shown in overlay)

  try {
    const data = await invoke('process_images', {
      inputPaths: inputPaths,
      pipelines: pipelines
    });

    if (data.success) {
      outputPaths = [];
      if (data.outputs) {
        outputPaths = data.outputs;
        outputEl.innerHTML = '<div class="multi-preview">' + data.outputs.map((path, i) => `<img alt="Output" data-path="${path.replace(/"/g, '&quot;')}" class="output-image-clickable" title="Open in image viewer" />`).join('') + '</div>';
      } else if (data.output) {
        outputPaths = [data.output];
        outputEl.innerHTML = `<div class="multi-preview"><img alt="Output" data-path="${data.output.replace(/"/g, '&quot;')}" class="output-image-clickable" title="Open in image viewer" /></div>`;
      }
      outputEl.querySelectorAll('.output-image-clickable').forEach(img => {
        const p = img.getAttribute('data-path');
        if (p) setImageSrc(img, p);
        img.addEventListener('click', async () => {
          if (!p) return;
          try { await invoke('open_file', { path: p }); } catch (e) { console.error('Open failed:', e); }
        });
      });
      outputEl.classList.remove('error');
      updateOutputButtons();
      playNotificationSound();
      const doneMsg = (outputPaths.length > 1 && window.t) ? t('notify.complete_multi_body', {n: outputPaths.length}) : (window.t ? t('notify.complete_body') : 'Your image is ready.');
      void notifyBakeComplete(true, doneMsg);
    } else {
      const cancelled = String(data.error || '').toLowerCase().includes('cancel');
      const cancelledMsg = window.t ? t('bake.cancelled') : 'Cancelled.';
      const errMsg = window.t ? t('bake.error', {msg: data.error}) : `Error: ${data.error}`;
      outputEl.innerHTML = `<span class="${cancelled ? 'output-hint' : 'error-msg'}">${cancelled ? cancelledMsg : errMsg}</span>`;
      outputEl.classList.add('error');
      outputPaths = [];
      updateOutputButtons();
      if (!cancelled) void notifyBakeComplete(false, window.t ? t('notify.failed_body') : `Bake failed: ${data.error || 'unknown error'}`);
    }
  } catch (err) {
    const cancelled = String(err?.message || err || '').toLowerCase().includes('cancel');
    const cancelledMsg = window.t ? t('bake.cancelled') : 'Cancelled.';
    const errMsg = window.t ? t('bake.error', {msg: (err.message || err)}) : `Error: ${err.message || err}`;
    outputEl.innerHTML = `<span class="${cancelled ? 'output-hint' : 'error-msg'}">${cancelled ? cancelledMsg : errMsg}</span>`;
    outputEl.classList.add('error');
    outputPaths = [];
    updateOutputButtons();
    if (!cancelled) void notifyBakeComplete(false, window.t ? t('notify.failed_body') : `Bake failed: ${err.message || err}`);
  } finally {
    clearInterval(interval);
    if (typeof unlistenProgress === 'function') { try { unlistenProgress(); } catch (_) {} }
    btn.classList.remove('loading');
    btn.textContent = (window.t ? t('bake') : 'Bake!');
    btn.disabled = false;
    const stopBtn = document.getElementById('stop-btn');
    if (stopBtn) { stopBtn.hidden = true; stopBtn.disabled = false; }
    const progressOverlay = document.getElementById('progress-overlay');
    if (progressOverlay) progressOverlay.hidden = true;
    document.title = (window.t ? t('bake.ready') : 'ready!');
    downloadBtn.disabled = !outputPaths.length;
    useOutputBtn.disabled = !outputPaths.length;
  }
}

document.getElementById('search').addEventListener('input', renderOperations);
document.getElementById('image-input').addEventListener('change', handleImageUpload);
document.getElementById('bake-btn').addEventListener('click', bake);
document.getElementById('stop-btn')?.addEventListener('click', async () => {
  const btn = document.getElementById('stop-btn');
  if (btn) btn.disabled = true;
  try { await invoke('cancel_processing'); } catch (e) { console.error(e); }
});
document.getElementById('add-pipeline-btn').addEventListener('click', addPipeline);
document.getElementById('auto-bake').addEventListener('change', () => {
  triggerAutoBake();
});

document.getElementById('menu-btn').addEventListener('click', () => {
  document.getElementById('menu-modal').classList.add('open');
});

document.getElementById('close-menu').addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('menu-modal').classList.remove('open');
});

document.getElementById('menu-modal').addEventListener('click', (e) => {
  if (e.target.id === 'menu-modal') {
    document.getElementById('menu-modal').classList.remove('open');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const recipeStep = e.target.closest('.recipe-step');
    const isTextarea = e.target.matches('textarea');
    if (!isTextarea && (recipeStep || e.target.classList.contains('pipeline-repeat-input'))) {
      e.target.blur();
      triggerAutoBake();
    } else if (!e.target.matches('input, select, textarea')) {
      bake();
    }
  }
});

document.getElementById('output-preview').addEventListener('click', (e) => {
  const img = e.target.closest('img');
  if (img) {
    window.open(img.src, '_blank');
  }
});

window.closeModal = function() {
  document.getElementById('img-modal').classList.remove('open');
};

loadOperations();
loadPipelineList();
initClient();

addPipeline();

document.getElementById('input-preview').addEventListener('click', (e) => {
  const img = e.target.closest('img');
  if (img) {
    inputFilenames = [];
    inputPaths = [];
    outputPaths = [];
    document.getElementById('input-preview').innerHTML = `
      <label for="image-input" class="upload-btn">Upload Image</label>
    `;
    document.getElementById('image-input').value = '';
    document.getElementById('output-preview').innerHTML = '';
    updateBakeButton();
    updateOutputButtons();
  }
});

document.getElementById('save-btn').addEventListener('click', async () => {
  try {
    const state = { version: 1, pipelines };
    const saved = await invoke('save_pipelines_file', { state });
    if (!saved) return;
  } catch (err) {
    console.error('Save failed:', err);
    alert('Failed to save pipelines');
  }
});

document.getElementById('load-btn').addEventListener('click', async () => {
  try {
    const state = await invoke('load_pipelines_file');
    if (!state) return;
    const loaded = Array.isArray(state?.pipelines) ? state.pipelines : (Array.isArray(state) ? state : null);
    if (!loaded) {
      alert('Invalid pipelines file');
      return;
    }
    pipelines = loaded.map((p, i) => ({
      id: typeof p.id === 'number' ? p.id : Date.now() + i,
      name: typeof p.name === 'string' && p.name.trim() ? p.name : `Pipeline ${i + 1}`,
      repeat: Math.max(1, parseInt(p.repeat, 10) || 1),
      recipe: Array.isArray(p.recipe) ? p.recipe.filter(s => s && typeof s.id === 'string').map(s => ({
        id: s.id,
        args: (s.args && typeof s.args === 'object') ? s.args : {}
      })) : []
    }));
    if (pipelines.length === 0) {
      pipelines = [{ id: Date.now(), name: 'Pipeline 1', repeat: 1, recipe: [] }];
    }
    renderPipelines();
    updateBakeButton();
    triggerAutoBake();
  } catch (err) {
    console.error('Failed to load state:', err);
    alert(window.t ? t('bake.error', {msg: 'Failed to load pipelines'}) : 'Failed to load pipelines');
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    const ready = window.t ? t('bake.ready') : 'ready!';
    if (document.title === 'ready!' || document.title === ready) document.title = 'glitch-kitchen';
    loadPipelineList();
  }
});
window.addEventListener('focus', () => { loadPipelineList(); });

function getPipelinesDir() {
  return localStorage.getItem('gk_pipelines_dir') || '';
}

function setPipelinesDir(dir) {
  if (dir) localStorage.setItem('gk_pipelines_dir', dir);
  else localStorage.removeItem('gk_pipelines_dir');
  const el = document.getElementById('pipelines-dir-value');
  if (el) el.textContent = dir || '';
}

function initPipelinesDirSetting() {
  setPipelinesDir(getPipelinesDir());
  const pick = document.getElementById('pick-pipelines-dir-btn');
  const clear = document.getElementById('clear-pipelines-dir-btn');
  if (pick) pick.addEventListener('click', async () => {
    try {
      const selected = await window.__TAURI__.dialog.open({ directory: true, multiple: false, title: window.t ? t('settings.pipelines_dir') : 'Pipelines directory' });
      if (selected) {
        setPipelinesDir(selected);
        loadPipelineList();
      }
    } catch (err) {
      console.error('Failed to pick pipelines dir:', err);
    }
  });
  if (clear) clear.addEventListener('click', () => {
    setPipelinesDir('');
    loadPipelineList();
  });
}

async function loadPipelineList() {
  try {
    const dir = getPipelinesDir() || null;
    const files = await invoke('list_pipelines', { dir });
    const select = document.getElementById('pipeline-select');
    const selected = select.dataset.selected || '';
    select.innerHTML = `<option value="">${window.t ? t('pipelines.load') : 'Load Pipeline'}</option>`;
    files.forEach(file => {
      const option = document.createElement('option');
      option.value = file;
      option.textContent = file.replace('.json', '');
      if (file === selected) option.selected = true;
      select.appendChild(option);
    });
  } catch (err) {
    console.error('Failed to load pipeline list:', err);
  }
}

document.getElementById('pipeline-select').addEventListener('change', async (e) => {
  const file = e.target.value;
  if (!file) return;
  
  try {
    const dir = getPipelinesDir() || null;
    const state = await invoke('read_pipeline', { name: file, dir });
    if (state.pipelines) {
      pipelines = state.pipelines;
      renderPipelines();
      updateBakeButton();
      triggerAutoBake();
      e.target.dataset.selected = file;
    }
  } catch (err) {
    console.error('Failed to load pipeline:', err);
  }
});

document.getElementById('download-output-btn').addEventListener('click', async () => {
  if (outputPaths.length === 0) return;
  for (const path of outputPaths) {
    try {
      const saved = await invoke('save_output_as', { sourcePath: path });
      if (saved === null || saved === undefined) break; // cancelled
    } catch (err) {
      console.error('Save failed:', err);
      alert('Failed to save image: ' + err);
      break;
    }
  }
});

document.getElementById('use-output-as-input-btn').addEventListener('click', async () => {
  if (outputPaths.length === 0) return;
  
  inputFilenames = [];
  inputPaths = [];
  
  const previewContainer = document.getElementById('input-preview');
  previewContainer.innerHTML = '<div class="multi-preview"></div>';
  const multiPreview = previewContainer.querySelector('.multi-preview');
  
  for (const path of outputPaths) {
    const bytes = await invoke('read_image_bytes', { path });
    const filename = path.split('/').pop() || 'image.png';

    try {
      const data = await invoke('upload_image', { name: filename, bytes });
      inputFilenames.push(data.filename);
      inputPaths.push(data.path);

      const imgContainer = document.createElement('div');
      imgContainer.style.position = 'relative';
      imgContainer.classList.add('img-drag');

      const handle = document.createElement('span');
      handle.className = 'img-handle';
      handle.textContent = '⋮⋮';
      imgContainer.appendChild(handle);

      const img = document.createElement('img');
      await setImageSrc(img, data.path);
      img.alt = filename;
      img.dataset.path = data.path;
      img.dataset.filename = data.filename;
      imgContainer.appendChild(img);
      
      multiPreview.appendChild(imgContainer);
    } catch (err) {
      console.error('Upload failed:', err);
    }
  }
  
  initImageReorder();
  updateBakeButton();
  triggerAutoBake();
});


function initTheme() {
  const select = document.getElementById('theme-select');
  const saved = localStorage.getItem('gk_theme') || 'dark';
  const theme = ['dark', 'light', 'gruvbox', 'high-contrast'].includes(saved) ? saved : 'dark';
  document.documentElement.dataset.theme = theme;
  if (select) {
    select.value = theme;
    select.addEventListener('change', () => {
      const v = select.value;
      document.documentElement.dataset.theme = v;
      localStorage.setItem('gk_theme', v);
    });
  }
}
initTheme();

function initLanguage() {
  const select = document.getElementById('language-select');
  const lang = window.getCurrentLang ? window.getCurrentLang() : (localStorage.getItem('gk-lang') || 'en');
  if (select) {
    select.value = (window.I18N && window.I18N[lang]) ? lang : 'en';
    select.addEventListener('change', () => {
      window.setLanguage(select.value);
      if (window.__renderThreadLimit) window.__renderThreadLimit();
      updateBakeButton();
      if (typeof renderOperations === 'function') renderOperations();
      if (typeof renderPipelines === 'function') renderPipelines();
    });
  }
  window.applyI18n && window.applyI18n();
  if (window.__renderThreadLimit) window.__renderThreadLimit();
}
initLanguage();

function initSettingsToggles() {
  const pairs = [
    ['notify-enabled', 'gk_notify_enabled', false],
    ['sound-enabled', 'gk_sound_enabled', true],
    ['auto-bake', 'gk_auto_bake', false],
  ];
  for (const [id, key, def] of pairs) {
    const el = document.getElementById(id);
    if (!el) continue;
    const saved = localStorage.getItem(key);
    if (saved !== null) el.checked = saved === '1';
    el.addEventListener('change', () => localStorage.setItem(key, el.checked ? '1' : '0'));
  }
}
initSettingsToggles();
initPipelinesDirSetting();

function initBeepVolume() {
  const input = document.getElementById('beep-volume');
  const valueEl = document.getElementById('beep-volume-value');
  if (!input) return;
  const saved = localStorage.getItem('gk_beep_volume');
  let val = saved !== null ? parseInt(saved, 10) : 10;
  if (!Number.isFinite(val)) val = 10;
  val = Math.max(0, Math.min(100, val));
  input.value = String(val);
  const render = (v) => { if (valueEl) valueEl.textContent = `${v}%`; };
  render(val);
  input.addEventListener('input', () => {
    const v = Math.max(0, Math.min(100, parseInt(input.value, 10) || 0));
    render(v);
    localStorage.setItem('gk_beep_volume', String(v));
  });
}
initBeepVolume();

async function initThreadLimit() {
  const input = document.getElementById('thread-limit');
  const valueEl = document.getElementById('thread-limit-value');
  const maxEl = document.getElementById('thread-limit-max');
  if (!input) return;

  let maxThreads = 8;
  try { maxThreads = await invoke('get_max_threads'); } catch (_) {}
  input.max = String(maxThreads);
  if (maxEl) maxEl.textContent = String(maxThreads);

  const saved = localStorage.getItem('gk_thread_limit');
  let val = saved !== null ? (parseInt(saved, 10) || 0) : 0;
  if (val > maxThreads) val = maxThreads;
  input.value = String(val);

  const render = (v) => {
    if (valueEl) valueEl.textContent = v === 0 ? `auto (${maxThreads})` : String(v);
  };
  window.__renderThreadLimit = () => render(Math.max(0, Math.min(maxThreads, parseInt(input.value, 10) || 0)));
  render(val);

  try { await invoke('set_thread_limit', { threads: val }); } catch (_) {}

  input.addEventListener('input', async () => {
    const v = Math.max(0, Math.min(maxThreads, parseInt(input.value, 10) || 0));
    render(v);
    localStorage.setItem('gk_thread_limit', String(v));
    try { await invoke('set_thread_limit', { threads: v }); } catch (e) { console.error(e); }
  });
}
initThreadLimit();
