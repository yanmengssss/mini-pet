import { invoke } from '@tauri-apps/api/core';

interface CaptureInfoPayload {
  x: number;
  y: number;
  width: number;
  height: number;
  image_data_url: string;
}

const STORAGE_KEY = 'minipet.translate.prefs.v1';

const bgImg = document.getElementById('bg-img') as HTMLImageElement;
const mask = document.getElementById('mask') as HTMLDivElement;
const selection = document.getElementById('selection') as HTMLDivElement;
const sizeTag = document.getElementById('size-tag') as HTMLDivElement;

let imgWidth = window.innerWidth;
let imgHeight = window.innerHeight;
let dragging = false;
let startX = 0;
let startY = 0;
let curX = 0;
let curY = 0;
let finished = false;

function getSavedOcrLang(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return 'auto';
    return (JSON.parse(raw) as Record<string, string>).ocrLang || 'auto';
  } catch {
    return 'auto';
  }
}

function updateSelectionBox() {
  const left = Math.min(startX, curX);
  const top = Math.min(startY, curY);
  const w = Math.abs(curX - startX);
  const h = Math.abs(curY - startY);

  mask.style.display = 'none';
  selection.style.display = 'block';
  selection.style.left = `${left}px`;
  selection.style.top = `${top}px`;
  selection.style.width = `${w}px`;
  selection.style.height = `${h}px`;

  const pxW = Math.round((w / window.innerWidth) * imgWidth);
  const pxH = Math.round((h / window.innerHeight) * imgHeight);
  sizeTag.style.display = 'block';
  sizeTag.textContent = `${pxW} × ${pxH}`;
  sizeTag.style.left = `${left}px`;
  sizeTag.style.top = `${top > 30 ? top - 28 : top + h + 6}px`;
}

async function cancelCapture() {
  if (finished) return;
  finished = true;
  await invoke('cancel_screen_capture');
}

window.addEventListener('mousedown', (e) => {
  if (e.button === 2) {
    e.preventDefault();
    void cancelCapture();
    return;
  }
  if (e.button !== 0 || finished) return;
  dragging = true;
  startX = e.clientX;
  startY = e.clientY;
  curX = e.clientX;
  curY = e.clientY;
  updateSelectionBox();
});

window.addEventListener('mousemove', (e) => {
  if (!dragging || finished) return;
  curX = e.clientX;
  curY = e.clientY;
  updateSelectionBox();
});

window.addEventListener('mouseup', async (e) => {
  if (!dragging || e.button !== 0 || finished) return;
  dragging = false;
  curX = e.clientX;
  curY = e.clientY;

  const left = Math.min(startX, curX);
  const top = Math.min(startY, curY);
  const w = Math.abs(curX - startX);
  const h = Math.abs(curY - startY);

  if (w < 6 || h < 6) {
    // 选区太小，恢复等待重新框选
    selection.style.display = 'none';
    sizeTag.style.display = 'none';
    mask.style.display = 'block';
    return;
  }

  finished = true;
  const rx = left / window.innerWidth;
  const ry = top / window.innerHeight;
  const rw = w / window.innerWidth;
  const rh = h / window.innerHeight;

  try {
    await invoke('finish_screen_capture', {
      rx,
      ry,
      rw,
      rh,
      langTag: getSavedOcrLang(),
    });
  } catch {
    await invoke('cancel_screen_capture');
  }
});

window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  void cancelCapture();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    void cancelCapture();
  }
});

async function init() {
  try {
    const info = await invoke<CaptureInfoPayload>('get_capture_image');
    imgWidth = info.width;
    imgHeight = info.height;
    bgImg.src = info.image_data_url;
  } catch {
    await cancelCapture();
  }
}

void init();
