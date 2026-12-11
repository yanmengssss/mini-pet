import './notes.css';
import { emit, listen } from '@tauri-apps/api/event';
import {
  createNoteItem,
  formatFullDateTime,
  formatNoteTime,
  getNoteDisplayTitle,
  getNoteSnippet,
  isNoteEmpty,
  loadNotepad,
  NOTEPAD_STORAGE_KEY,
  saveNotepad,
  type NoteItem,
} from './notepad';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const searchInput = document.getElementById('search-input') as HTMLInputElement;
const newNoteBtn = document.getElementById('new-note-btn')!;
const noteListEl = document.getElementById('note-list')!;
const noteCountEl = document.getElementById('note-count')!;
const editorMetaEl = document.getElementById('editor-meta')!;
const pinBtn = document.getElementById('pin-btn')!;
const todoBtn = document.getElementById('todo-btn')!;
const copyBtn = document.getElementById('copy-btn')!;
const deleteBtn = document.getElementById('delete-btn')!;
const titleInput = document.getElementById('note-title-input') as HTMLInputElement;
const bodyTextarea = document.getElementById('note-body-textarea') as HTMLTextAreaElement;

let state = loadNotepad();
if (new URLSearchParams(window.location.search).get('pinned') === '1' && state.pinnedId) {
  state.activeId = state.pinnedId;
  saveNotepad(state);
}
let searchQuery = '';
let metaFlashTimer: number | null = null;

function notifyPetWindow(): void {
  if (isTauri) {
    void emit('pet://notes-updated').catch(() => {});
  }
}

function getActiveNote(): NoteItem {
  const found = state.notes.find((n) => n.id === state.activeId);
  if (found) return found;
  if (state.notes.length === 0) {
    const fresh = createNoteItem();
    state.notes.push(fresh);
    state.activeId = fresh.id;
  } else {
    state.activeId = state.notes[0].id;
  }
  return state.notes[0];
}

function getSortedFilteredNotes(): NoteItem[] {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? state.notes.filter(
        (n) =>
          n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)
      )
    : [...state.notes];

  filtered.sort((a, b) => {
    const aPinned = a.id === state.pinnedId ? 1 : 0;
    const bPinned = b.id === state.pinnedId ? 1 : 0;
    if (aPinned !== bPinned) return bPinned - aPinned;
    return b.updatedAt - a.updatedAt;
  });
  return filtered;
}

function updateMeta(flashText?: string): void {
  if (metaFlashTimer) {
    window.clearTimeout(metaFlashTimer);
    metaFlashTimer = null;
  }
  if (flashText) {
    editorMetaEl.textContent = flashText;
    metaFlashTimer = window.setTimeout(() => {
      updateMeta();
    }, 1600);
    return;
  }
  const active = getActiveNote();
  const chars = (active.title + active.body).replace(/\s/g, '').length;
  editorMetaEl.textContent = `${formatFullDateTime(active.updatedAt)} · ${chars} 字`;
}

function renderSidebar(): void {
  const items = getSortedFilteredNotes();
  noteListEl.innerHTML = '';

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'note-list-empty';
    empty.textContent = searchQuery.trim() ? '没有找到匹配的备忘录' : '暂无备忘录';
    noteListEl.appendChild(empty);
  } else {
    for (const note of items) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'note-card';
      card.setAttribute('role', 'option');
      const isActive = note.id === state.activeId;
      card.setAttribute('aria-selected', String(isActive));
      if (isActive) card.classList.add('active');

      const titleRow = document.createElement('div');
      titleRow.className = 'note-card-title-row';

      if (note.id === state.pinnedId) {
        const pin = document.createElement('span');
        pin.className = 'note-card-pin';
        pin.textContent = '📌';
        titleRow.appendChild(pin);
      }

      const titleEl = document.createElement('span');
      titleEl.className = 'note-card-title';
      titleEl.textContent = getNoteDisplayTitle(note);
      titleRow.appendChild(titleEl);

      const subRow = document.createElement('div');
      subRow.className = 'note-card-sub';

      const timeEl = document.createElement('span');
      timeEl.className = 'note-card-time';
      timeEl.textContent = formatNoteTime(note.updatedAt);

      const snippetEl = document.createElement('span');
      snippetEl.className = 'note-card-snippet';
      snippetEl.textContent = getNoteSnippet(note);

      subRow.append(timeEl, snippetEl);
      card.append(titleRow, subRow);

      card.addEventListener('click', () => {
        state.activeId = note.id;
        saveNotepad(state);
        renderAll();
        bodyTextarea.focus();
      });

      noteListEl.appendChild(card);
    }
  }

  noteCountEl.textContent = `${state.notes.length} 条备忘录`;
}

function renderEditor(): void {
  const active = getActiveNote();
  if (titleInput.value !== active.title) {
    titleInput.value = active.title;
  }
  if (bodyTextarea.value !== active.body) {
    bodyTextarea.value = active.body;
  }

  const isPinned = state.pinnedId === active.id && !isNoteEmpty(active);
  pinBtn.classList.toggle('active', isPinned);
  pinBtn.textContent = isPinned ? '📌 已挂头顶' : '📌 挂头顶';
  updateMeta();
}

function renderAll(): void {
  renderSidebar();
  renderEditor();
}

function createAndSelectNote(): void {
  const current = getActiveNote();
  // 如果当前已经是一条全新空白备忘录，直接聚焦输入
  if (isNoteEmpty(current) && !searchQuery.trim()) {
    titleInput.focus();
    return;
  }
  searchQuery = '';
  searchInput.value = '';
  const fresh = createNoteItem();
  state.notes.unshift(fresh);
  state.activeId = fresh.id;
  saveNotepad(state);
  renderAll();
  titleInput.focus();
}

function handleContentChange(): void {
  const active = getActiveNote();
  active.title = titleInput.value;
  active.body = bodyTextarea.value;
  active.updatedAt = Date.now();

  if (state.pinnedId === active.id && isNoteEmpty(active)) {
    state.pinnedId = null;
  }

  saveNotepad(state);
  renderSidebar();
  const isPinned = state.pinnedId === active.id && !isNoteEmpty(active);
  pinBtn.classList.toggle('active', isPinned);
  pinBtn.textContent = isPinned ? '📌 已挂头顶' : '📌 挂头顶';
  updateMeta();
  notifyPetWindow();
}

titleInput.addEventListener('input', handleContentChange);
bodyTextarea.addEventListener('input', handleContentChange);

titleInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    bodyTextarea.focus();
  }
});

searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value;
  renderSidebar();
});

newNoteBtn.addEventListener('click', createAndSelectNote);

pinBtn.addEventListener('click', () => {
  const active = getActiveNote();
  if (isNoteEmpty(active)) {
    updateMeta('先写点内容再挂到头顶哦');
    titleInput.focus();
    return;
  }
  if (state.pinnedId === active.id) {
    state.pinnedId = null;
    updateMeta('已取消猫猫头顶便签');
  } else {
    state.pinnedId = active.id;
    updateMeta('已挂到猫猫头顶 📌');
  }
  saveNotepad(state);
  renderAll();
  notifyPetWindow();
});

todoBtn.addEventListener('click', () => {
  const el = bodyTextarea;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const before = el.value.slice(0, start);
  const after = el.value.slice(end);
  const needNewline = before.length > 0 && !before.endsWith('\n');
  const insert = `${needNewline ? '\n' : ''}- [ ] `;
  el.value = `${before}${insert}${after}`;
  const cursor = start + insert.length;
  el.setSelectionRange(cursor, cursor);
  handleContentChange();
  el.focus();
});

copyBtn.addEventListener('click', async () => {
  const active = getActiveNote();
  const fullText = [active.title.trim(), active.body].filter(Boolean).join('\n\n');
  if (!fullText.trim()) {
    updateMeta('当前备忘录为空');
    return;
  }
  try {
    await navigator.clipboard.writeText(fullText);
    updateMeta('已复制到剪贴板 ✓');
  } catch {
    updateMeta('复制失败');
  }
});

deleteBtn.addEventListener('click', () => {
  const active = getActiveNote();
  if (state.notes.length > 1) {
    const idx = state.notes.findIndex((n) => n.id === active.id);
    state.notes.splice(idx, 1);
    if (state.pinnedId === active.id) {
      state.pinnedId = null;
    }
    state.activeId = state.notes[Math.min(idx, state.notes.length - 1)].id;
    updateMeta('已删除备忘录');
  } else {
    active.title = '';
    active.body = '';
    active.updatedAt = Date.now();
    if (state.pinnedId === active.id) {
      state.pinnedId = null;
    }
    updateMeta('已清空内容');
  }
  saveNotepad(state);
  renderAll();
  notifyPetWindow();
});

// 快捷键：Ctrl+N 新建、Ctrl+F 搜索
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    createAndSelectNote();
  } else if (e.ctrlKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
});

// 支持从猫猫头顶便签点击后定位到置顶笔记
if (isTauri) {
  listen<{ focusPinned?: boolean }>('pet://notes-focus', (event) => {
    state = loadNotepad();
    if (event.payload?.focusPinned && state.pinnedId) {
      state.activeId = state.pinnedId;
      saveNotepad(state);
    }
    renderAll();
    bodyTextarea.focus();
  });
}

window.addEventListener('storage', (e) => {
  if (e.key === NOTEPAD_STORAGE_KEY) {
    state = loadNotepad();
    renderAll();
  }
});

renderAll();
titleInput.focus();
