import { invoke } from '@tauri-apps/api/core';

interface HotkeyBinding {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  vk: number;
  label: string;
}

interface ShortcutConfig {
  toggleVisible: HotkeyBinding;
  toggleNotes: HotkeyBinding;
  toggleTranslate: HotkeyBinding;
  screenOcr: HotkeyBinding;
}

type ActionKey = keyof ShortcutConfig;

const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.recorder-btn'));
const statusEl = document.getElementById('status-msg') as HTMLSpanElement;
const resetBtn = document.getElementById('reset-btn') as HTMLButtonElement;

let currentConfig: ShortcutConfig | null = null;
let recordingKey: ActionKey | null = null;

function setStatus(msg: string, kind: 'normal' | 'ok' | 'err' = 'normal') {
  statusEl.textContent = msg;
  statusEl.className = kind === 'normal' ? 'status' : `status ${kind}`;
}

function renderButtons() {
  if (!currentConfig) return;
  for (const btn of buttons) {
    const key = btn.dataset.key as ActionKey;
    if (recordingKey === key) {
      btn.textContent = '请按下快捷键…';
      btn.classList.add('recording');
    } else {
      btn.textContent = currentConfig[key].label;
      btn.classList.remove('recording');
    }
  }
}

function stopRecording() {
  if (recordingKey === null) return;
  recordingKey = null;
  void invoke('set_shortcut_recording', { recording: false });
  renderButtons();
}

function startRecording(key: ActionKey) {
  recordingKey = key;
  void invoke('set_shortcut_recording', { recording: true });
  setStatus('请按下新的组合键，按 Esc 取消');
  renderButtons();
}

function eventCodeToVk(code: string): number | null {
  if (/^Key([A-Z])$/.test(code)) {
    return code.charCodeAt(3); // 'A'..'Z' == 0x41..0x5A
  }
  if (/^Digit([0-9])$/.test(code)) {
    return code.charCodeAt(5); // '0'..'9' == 0x30..0x39
  }
  const fMatch = /^F([1-9]|1[0-2])$/.exec(code);
  if (fMatch) {
    return 0x6f + Number(fMatch[1]); // F1..F12 == 0x70..0x7B
  }
  return null;
}

for (const btn of buttons) {
  btn.addEventListener('click', () => {
    const key = btn.dataset.key as ActionKey;
    if (recordingKey === key) {
      stopRecording();
      setStatus('已取消录制');
      return;
    }
    startRecording(key);
  });
}

window.addEventListener('keydown', async (e) => {
  if (recordingKey === null || !currentConfig) return;
  e.preventDefault();
  e.stopPropagation();

  if (e.key === 'Escape') {
    stopRecording();
    setStatus('已取消录制');
    return;
  }

  // 忽略单独按下修饰键
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
    return;
  }

  if (!e.ctrlKey && !e.shiftKey && !e.altKey) {
    setStatus('请至少配合 Ctrl / Shift / Alt 之一使用', 'err');
    return;
  }

  const vk = eventCodeToVk(e.code);
  if (vk === null) {
    setStatus('仅支持字母 (A-Z)、数字 (0-9) 或 F1~F12', 'err');
    return;
  }

  const targetKey = recordingKey;
  const nextConfig: ShortcutConfig = {
    ...currentConfig,
    [targetKey]: {
      ctrl: e.ctrlKey,
      shift: e.shiftKey,
      alt: e.altKey,
      vk,
      label: '',
    },
  };

  stopRecording();

  try {
    currentConfig = await invoke<ShortcutConfig>('save_shortcut_config', { config: nextConfig });
    renderButtons();
    setStatus(`已保存：${currentConfig[targetKey].label}`, 'ok');
  } catch (err) {
    renderButtons();
    setStatus(typeof err === 'string' ? err : String(err), 'err');
  }
});

window.addEventListener('blur', () => {
  if (recordingKey !== null) {
    stopRecording();
    setStatus('已取消录制');
  }
});

window.addEventListener('beforeunload', () => {
  void invoke('set_shortcut_recording', { recording: false });
});

resetBtn.addEventListener('click', async () => {
  stopRecording();
  try {
    currentConfig = await invoke<ShortcutConfig>('reset_shortcut_config');
    renderButtons();
    setStatus('已恢复默认快捷键', 'ok');
  } catch (err) {
    setStatus(typeof err === 'string' ? err : String(err), 'err');
  }
});

async function init() {
  try {
    currentConfig = await invoke<ShortcutConfig>('get_shortcut_config');
    renderButtons();
  } catch (err) {
    setStatus(`读取配置失败：${String(err)}`, 'err');
  }
}

void init();
