import './translate.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

interface OcrLanguage {
  tag: string;
  display_name: string;
}

interface TranslateResult {
  translated: string;
  detected_lang: string;
  target_lang: string;
  engine_used: string;
}

interface OcrResultPayload {
  text: string;
  autoTranslate: boolean;
}

interface ShortcutConfig {
  toggleVisible: { label: string };
  toggleNotes: { label: string };
  toggleTranslate: { label: string };
  screenOcr: { label: string };
}

const STORAGE_KEY = 'minipet.translate.prefs.v1';

const fromSelect = document.getElementById('from-lang') as HTMLSelectElement;
const toSelect = document.getElementById('to-lang') as HTMLSelectElement;
const swapBtn = document.getElementById('swap-btn') as HTMLButtonElement;
const engineSelect = document.getElementById('engine-select') as HTMLSelectElement;
const ocrLangSelect = document.getElementById('ocr-lang') as HTMLSelectElement;
const captureBtn = document.getElementById('capture-btn') as HTMLButtonElement;

const sourceText = document.getElementById('source-text') as HTMLTextAreaElement;
const targetText = document.getElementById('target-text') as HTMLDivElement;
const statusBadge = document.getElementById('status-badge') as HTMLSpanElement;
const charCount = document.getElementById('char-count') as HTMLSpanElement;
const toastMsg = document.getElementById('toast-msg') as HTMLSpanElement;

const uploadImgBtn = document.getElementById('upload-img-btn') as HTMLButtonElement;
const fileInput = document.getElementById('file-input') as HTMLInputElement;
const copySrcBtn = document.getElementById('copy-src-btn') as HTMLButtonElement;
const clearBtn = document.getElementById('clear-btn') as HTMLButtonElement;
const translateBtn = document.getElementById('translate-btn') as HTMLButtonElement;
const copyDstBtn = document.getElementById('copy-dst-btn') as HTMLButtonElement;
const dropOverlay = document.getElementById('drop-overlay') as HTMLDivElement;
const hkTranslateEl = document.getElementById('hk-translate') as HTMLElement;
const hkOcrEl = document.getElementById('hk-ocr') as HTMLElement;
const shortcutsBtn = document.getElementById('shortcuts-btn') as HTMLButtonElement;

let debounceTimer: number | null = null;
let toastTimer: number | null = null;
let translateSeq = 0;
let lastTranslated = '';

function showToast(msg: string) {
  toastMsg.textContent = msg;
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    toastMsg.textContent = '';
  }, 2200);
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const prefs = JSON.parse(raw) as Record<string, string>;
    if (prefs.from) fromSelect.value = prefs.from;
    if (prefs.to) toSelect.value = prefs.to;
    if (prefs.engine) engineSelect.value = prefs.engine;
  } catch {
    // ignore
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        from: fromSelect.value,
        to: toSelect.value,
        engine: engineSelect.value,
        ocrLang: ocrLangSelect.value,
      }),
    );
  } catch {
    // ignore
  }
}

function updateCharCount() {
  const len = sourceText.value.length;
  charCount.textContent = `${len} 字`;
}

function setResultEmpty() {
  lastTranslated = '';
  targetText.textContent = '译文将显示在这里…';
  targetText.className = 'result-area empty';
  statusBadge.textContent = '';
  statusBadge.className = 'status-badge';
}

function engineLabel(engine: string): string {
  switch (engine) {
    case 'bing':
      return 'Bing';
    case 'google':
      return 'Google';
    case 'mymemory':
      return 'MyMemory';
    default:
      return engine;
  }
}

async function runTranslate() {
  const text = sourceText.value.trim();
  if (!text) {
    setResultEmpty();
    return;
  }

  const seq = ++translateSeq;
  targetText.textContent = '正在翻译…';
  targetText.className = 'result-area loading';
  statusBadge.textContent = '请求中…';
  statusBadge.className = 'status-badge';

  try {
    const res = await invoke<TranslateResult>('translate_text', {
      text,
      from: fromSelect.value,
      to: toSelect.value,
      engine: engineSelect.value,
    });
    if (seq !== translateSeq) return;

    lastTranslated = res.translated;
    targetText.textContent = res.translated || '（无译文）';
    targetText.className = 'result-area';

    const langHint = res.detected_lang
      ? `${res.detected_lang} → ${res.target_lang}`
      : `→ ${res.target_lang}`;
    statusBadge.textContent = `${langHint} · ${engineLabel(res.engine_used)}`;
    statusBadge.className = 'status-badge';
  } catch (err) {
    if (seq !== translateSeq) return;
    const msg = typeof err === 'string' ? err : String(err);
    lastTranslated = '';
    targetText.textContent = msg;
    targetText.className = 'result-area empty';
    statusBadge.textContent = '翻译失败';
    statusBadge.className = 'status-badge error';
  }
}

function scheduleTranslate(delay = 450) {
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer);
  }
  debounceTimer = window.setTimeout(() => {
    void runTranslate();
  }, delay);
}

function applyOcrText(text: string, autoTranslate: boolean) {
  const cleaned = text.trim();
  if (!cleaned) {
    showToast('未识别到文字');
    return;
  }
  sourceText.value = cleaned;
  updateCharCount();
  showToast('文字提取完成');
  if (autoTranslate) {
    void runTranslate();
  }
}

async function runOcrOnBlob(blob: Blob) {
  statusBadge.textContent = '正在 OCR 识别…';
  statusBadge.className = 'status-badge';
  showToast('正在识别图片中的文字…');

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });

  try {
    const text = await invoke<string>('ocr_image_base64', {
      imageBase64: dataUrl,
      langTag: ocrLangSelect.value,
    });
    applyOcrText(text, true);
  } catch (err) {
    const msg = typeof err === 'string' ? err : String(err);
    statusBadge.textContent = 'OCR 失败';
    statusBadge.className = 'status-badge error';
    showToast(msg);
  }
}

async function loadOcrLanguages() {
  try {
    const langs = await invoke<OcrLanguage[]>('get_ocr_languages');
    let savedOcr = 'auto';
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) savedOcr = (JSON.parse(raw) as Record<string, string>).ocrLang || 'auto';
    } catch {
      // ignore
    }

    ocrLangSelect.innerHTML = '<option value="auto">OCR: 系统默认</option>';
    for (const lang of langs) {
      const opt = document.createElement('option');
      opt.value = lang.tag;
      opt.textContent = `OCR: ${lang.display_name}`;
      ocrLangSelect.appendChild(opt);
    }
    if (Array.from(ocrLangSelect.options).some((o) => o.value === savedOcr)) {
      ocrLangSelect.value = savedOcr;
    }
  } catch {
    // ignore
  }
}

async function copyText(text: string, label: string) {
  if (!text.trim()) {
    showToast(`没有可复制的${label}`);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast(`已复制${label}`);
  } catch {
    showToast('复制失败');
  }
}

// 事件绑定
sourceText.addEventListener('input', () => {
  updateCharCount();
  if (!sourceText.value.trim()) {
    setResultEmpty();
    return;
  }
  scheduleTranslate(450);
});

sourceText.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    void runTranslate();
  }
});

// 支持 Ctrl+V 直接粘贴截图/图片进行 OCR
window.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of Array.from(items)) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        void runOcrOnBlob(file);
        return;
      }
    }
  }
});

// 支持拖拽图片文件进窗口进行 OCR
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (e.dataTransfer?.types.includes('Files')) {
    dragDepth += 1;
    dropOverlay.classList.remove('hidden');
  }
});

window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    dropOverlay.classList.add('hidden');
  }
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});

window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.classList.add('hidden');
  const file = e.dataTransfer?.files?.[0];
  if (file && file.type.startsWith('image/')) {
    void runOcrOnBlob(file);
  }
});

fromSelect.addEventListener('change', () => {
  savePrefs();
  if (sourceText.value.trim()) void runTranslate();
});

toSelect.addEventListener('change', () => {
  savePrefs();
  if (sourceText.value.trim()) void runTranslate();
});

engineSelect.addEventListener('change', () => {
  savePrefs();
  if (sourceText.value.trim()) void runTranslate();
});

ocrLangSelect.addEventListener('change', () => {
  savePrefs();
});

swapBtn.addEventListener('click', () => {
  const oldFrom = fromSelect.value;
  const oldTo = toSelect.value;
  if (oldFrom === 'auto' && oldTo === 'auto') {
    showToast('当前为自动检测模式');
    return;
  }
  fromSelect.value = oldTo === 'auto' ? 'auto' : oldTo;
  toSelect.value = oldFrom === 'auto' ? 'auto' : oldFrom;
  savePrefs();
  if (lastTranslated.trim()) {
    sourceText.value = lastTranslated;
    updateCharCount();
  }
  if (sourceText.value.trim()) {
    void runTranslate();
  }
});

captureBtn.addEventListener('click', () => {
  savePrefs();
  void invoke('start_screen_capture', { hideTranslate: true });
});

uploadImgBtn.addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (file) {
    void runOcrOnBlob(file);
  }
});

copySrcBtn.addEventListener('click', () => {
  void copyText(sourceText.value, '原文');
});

copyDstBtn.addEventListener('click', () => {
  void copyText(lastTranslated, '译文');
});

clearBtn.addEventListener('click', () => {
  sourceText.value = '';
  updateCharCount();
  setResultEmpty();
  sourceText.focus();
});

translateBtn.addEventListener('click', () => {
  if (debounceTimer !== null) window.clearTimeout(debounceTimer);
  void runTranslate();
});

shortcutsBtn.addEventListener('click', () => {
  void invoke('open_shortcuts_window');
});

function applyShortcutHints(cfg: ShortcutConfig) {
  hkTranslateEl.textContent = cfg.toggleTranslate.label;
  hkOcrEl.textContent = cfg.screenOcr.label;
  captureBtn.title = `截图提取文字 (${cfg.screenOcr.label})`;
}

async function init() {
  loadPrefs();
  updateCharCount();
  await loadOcrLanguages();

  try {
    const cfg = await invoke<ShortcutConfig>('get_shortcut_config');
    applyShortcutHints(cfg);
  } catch {
    // ignore
  }

  await listen<ShortcutConfig>('pet://shortcuts-updated', (event) => {
    applyShortcutHints(event.payload);
  });

  await listen<OcrResultPayload>('pet://ocr-result', (event) => {
    applyOcrText(event.payload.text, event.payload.autoTranslate);
  });

  // 如果窗口是刚因截图 OCR 新创建的，取出暂存的识别文本
  try {
    const pending = await invoke<string | null>('take_pending_ocr_text');
    if (pending !== null) {
      applyOcrText(pending, true);
    }
  } catch {
    // ignore
  }
}

void init();
