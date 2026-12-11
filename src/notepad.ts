export interface NoteItem {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

export interface NotepadState {
  notes: NoteItem[];
  activeId: string;
  pinnedId: string | null;
}

export const NOTEPAD_STORAGE_KEY = 'minipet_notepad_v2';
const LEGACY_NOTEPAD_V1_KEY = 'minipet_notepad_v1';

export function createNoteItem(title = '', body = ''): NoteItem {
  return {
    id: `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    body,
    updatedAt: Date.now(),
  };
}

function splitLegacyContent(raw: string): { title: string; body: string } {
  const lines = raw.split(/\r?\n/);
  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  if (firstIdx === -1) return { title: '', body: '' };
  const title = lines[firstIdx].trim();
  const body = lines.slice(firstIdx + 1).join('\n').replace(/^\n+/, '');
  return { title, body };
}

export function loadNotepad(legacyPinnedText = ''): NotepadState {
  try {
    const raw = localStorage.getItem(NOTEPAD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NotepadState>;
      if (Array.isArray(parsed.notes) && parsed.notes.length > 0) {
        const notes: NoteItem[] = parsed.notes
          .filter((n): n is NoteItem => Boolean(n && typeof n.id === 'string'))
          .map((n) => ({
            id: n.id,
            title: typeof n.title === 'string' ? n.title : '',
            body: typeof n.body === 'string' ? n.body : '',
            updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : Date.now(),
          }));

        if (notes.length > 0) {
          const activeId = notes.some((n) => n.id === parsed.activeId)
            ? (parsed.activeId as string)
            : notes[0].id;
          const pinnedId =
            parsed.pinnedId && notes.some((n) => n.id === parsed.pinnedId)
              ? parsed.pinnedId
              : null;
          return { notes, activeId, pinnedId };
        }
      }
    }

    // 兼容迁移 v1 数据
    const legacyRaw = localStorage.getItem(LEGACY_NOTEPAD_V1_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as {
        content?: string;
        pinned?: boolean;
        updatedAt?: number;
      };
      if (typeof parsed.content === 'string' && parsed.content.trim()) {
        const { title, body } = splitLegacyContent(parsed.content);
        const note = createNoteItem(title, body);
        note.updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();
        const migrated: NotepadState = {
          notes: [note],
          activeId: note.id,
          pinnedId: parsed.pinned ? note.id : null,
        };
        saveNotepad(migrated);
        return migrated;
      }
    }
  } catch {
    // ignore storage errors
  }

  const trimmedLegacy = legacyPinnedText.trim();
  const initial = createNoteItem(trimmedLegacy, '');
  const state: NotepadState = {
    notes: [initial],
    activeId: initial.id,
    pinnedId: trimmedLegacy ? initial.id : null,
  };
  saveNotepad(state);
  return state;
}

export function saveNotepad(state: NotepadState): void {
  try {
    localStorage.setItem(NOTEPAD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function getNoteDisplayTitle(note: NoteItem): string {
  const t = note.title.trim();
  if (t) return t;
  const firstBodyLine = note.body
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*]\s*\[[ xX]\]\s*/, '').trim())
    .find((l) => l.length > 0);
  return firstBodyLine || '新建备忘录';
}

export function getNoteSnippet(note: NoteItem): string {
  const lines = note.body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (note.title.trim()) {
    return lines[0] || '无附加文本';
  }
  return lines[1] || '无附加文本';
}

export function isNoteEmpty(note: NoteItem): boolean {
  return !note.title.trim() && !note.body.trim();
}

export function getPinnedSummary(state: NotepadState): string {
  if (!state.pinnedId) return '';
  const pinned = state.notes.find((n) => n.id === state.pinnedId);
  if (!pinned || isNoteEmpty(pinned)) return '';
  const title = getNoteDisplayTitle(pinned).replace(/^[-*]\s*\[[ xX]\]\s*/, '').trim();
  return title.length > 24 ? `${title.slice(0, 24)}…` : title;
}

export function formatNoteTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return `${hh}:${mm}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatFullDateTime(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const mo = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}年${mo}月${day}日 ${hh}:${mm}`;
}
