import './style.css';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { SvgPetRenderer } from './pet-renderer';
import { Live2DAdapter } from './live2d-loader';
import { PetSoundEngine } from './sound';
import {
  getPinnedSummary,
  isNoteEmpty,
  loadNotepad,
  NOTEPAD_STORAGE_KEY,
} from './notepad';
import {
  formatSeconds,
  getBackspaceLine,
  getCopyPasteLine,
  getFeedLine,
  getFlowLine,
  getIdleLine,
  getMilestoneReward,
  getPatLine,
  getPokeLine,
  getProfileLevel,
  getSceneLine,
  getTimeGreeting,
  getWakeLine,
  isLateNight,
  isNightLampTime,
  loadDailyStats,
  loadPrefs,
  loadProfile,
  saveDailyStats,
  savePrefs,
  saveProfile,
} from './companion';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const appEl = document.getElementById('app')!;
const petStage = document.getElementById('pet-stage')!;
const svgContainer = document.getElementById('svg-pet-container')!;
const live2dCanvas = document.getElementById('live2d-canvas') as HTMLCanvasElement;
const bubbleEl = document.getElementById('bubble')!;
const bubbleTextEl = document.getElementById('bubble-text')!;
const statusPill = document.getElementById('status-pill')!;
const statusText = document.getElementById('status-text')!;
const toolbar = document.getElementById('toolbar')!;

const notePill = document.getElementById('note-pill')!;
const noteText = document.getElementById('note-text')!;

const live2dModal = document.getElementById('live2d-modal')!;
const live2dInput = document.getElementById('live2d-url-input') as HTMLInputElement;
const live2dLoadBtn = document.getElementById('live2d-load-btn')!;
const live2dResetBtn = document.getElementById('live2d-reset-btn')!;
const live2dCloseBtn = document.getElementById('live2d-close-btn')!;

const svgPet = new SvgPetRenderer(svgContainer);
const live2d = new Live2DAdapter(live2dCanvas);
const sound = new PetSoundEngine();

const scaleClasses = ['scale-sm', 'scale-md', 'scale-lg'];
let prefs = loadPrefs();
let profile = loadProfile();
let dailyStats = loadDailyStats();
let notepad = loadNotepad(prefs.note);

let bubbleTimer: number | null = null;
let toolbarHideTimer: number | null = null;

// 番茄钟状态
let pomodoroSeconds = 0;
let pomodoroInterval: number | null = null;

// 喝水提醒状态（45 分钟）
let waterInterval: number | null = null;

// 发呆打盹 & 光标状态
let lastActivityAt = Date.now();
let sleepingSince: number | null = null;
let lastCursorPos: { x: number; y: number } | null = null;
let lastClickThrough: boolean | null = null;

// 打字热力 & 快捷键彩蛋追踪
let recentKeyTimestamps: number[] = [];
let currentHeatLevel: 0 | 1 | 2 = 0;
let lastFlowBubbleAt = 0;
let copyPasteStreak = 0;
let backspaceStreak = 0;
let lastHotkeyBubbleAt = 0;

// 系统感知状态
let lastScene = 'idle';
let lastSceneBubbleAt = 0;
let lastSystemAlertAt = 0;
let autoMusicActive = false;
let lastAudioHeardAt = 0;
let lastAudioBubbleAt = 0;
let ignoreSelfAudioUntil = 0;

function getToolbarBtn(action: string): HTMLButtonElement | null {
  return toolbar.querySelector<HTMLButtonElement>(`.tool-btn[data-action="${action}"]`);
}

function showBubble(text: string, duration = 3600): void {
  bubbleTextEl.textContent = text;
  bubbleEl.classList.remove('hidden');
  if (bubbleTimer) window.clearTimeout(bubbleTimer);
  bubbleTimer = window.setTimeout(() => {
    bubbleEl.classList.add('hidden');
  }, duration);
}

function spawnSparkle(x: number, y: number, symbol = '✨'): void {
  const el = document.createElement('span');
  el.className = 'sparkle';
  el.textContent = symbol;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  appEl.appendChild(el);
  window.setTimeout(() => el.remove(), 920);
}

function addExp(amount: number): void {
  const oldLevel = getProfileLevel(profile.exp);
  profile.exp += amount;
  saveProfile(profile);
  const newLevel = getProfileLevel(profile.exp);
  if (newLevel > oldLevel) {
    sound.playChime();
    svgPet.setMood('happy', 3500);
    spawnSparkle(appEl.clientWidth / 2, appEl.clientHeight / 2 - 36, '🌟');
    const unlockHint =
      newLevel === 2
        ? '解锁新皮肤「抹茶布丁」与「酷酷墨镜」!'
        : newLevel === 3
          ? '解锁新皮肤「星空蓝」与「小皇冠」!'
          : '亲密度更上一层楼!';
    showBubble(`亲密度升到 Lv.${newLevel} 🎉 ${unlockHint}`, 5500);
  }
}

function syncMusicVisual(): void {
  const active = prefs.musicManual || autoMusicActive;
  petStage.classList.toggle('is-music', active && sleepingSince === null);
  svgPet.setMusicMode(active && sleepingSince === null);
  getToolbarBtn('music')?.classList.toggle('active', prefs.musicManual);
}

function applyNoteUI(): void {
  notepad = loadNotepad(prefs.note);
  const pinnedText = getPinnedSummary(notepad);
  if (pinnedText) {
    noteText.textContent = pinnedText;
    notePill.classList.remove('hidden');
    appEl.classList.add('has-note');
  } else {
    notePill.classList.add('hidden');
    appEl.classList.remove('has-note');
  }
  const hasAnyContent = notepad.notes.some((n) => !isNoteEmpty(n));
  getToolbarBtn('note')?.classList.toggle('active', Boolean(pinnedText) || hasAnyContent);
}

function openNotesWindow(focusPinned = false): void {
  markActivity(false);
  if (isTauri) {
    void invoke('open_notes_window', { focusPinned }).catch(() => {
      showBubble('打开备忘录失败了 >_<');
    });
  } else {
    window.open('/notes.html', 'minipet-notes', 'width=760,height=500');
  }
}

function applyWaterReminder(enabled: boolean, notify = false): void {
  prefs.waterReminder = enabled;
  savePrefs(prefs);
  getToolbarBtn('water')?.classList.toggle('active', enabled);
  svgPet.setWaterCup(enabled);

  if (waterInterval) {
    window.clearInterval(waterInterval);
    waterInterval = null;
  }

  if (enabled) {
    if (notify) showBubble('已开启喝水提醒：每 45 分钟叫你喝口水，小水杯已摆好 💧');
    waterInterval = window.setInterval(() => {
      svgPet.setMood('happy', 3200);
      sound.playChime();
      showBubble('咕噜咕噜~ 该喝口水啦 💧', 5500);
    }, 45 * 60 * 1000);
  } else if (notify) {
    showBubble('已关闭喝水提醒');
  }
}

function applyInitialPrefs(): void {
  svgPet.setThemeIndex(prefs.themeIndex);
  svgPet.setAccessory(prefs.accessory);
  petStage.classList.add(scaleClasses[prefs.scaleIdx] ?? 'scale-md');
  sound.setSfxEnabled(prefs.sfxEnabled);

  const sfxBtn = getToolbarBtn('sfx');
  if (sfxBtn) {
    sfxBtn.textContent = prefs.sfxEnabled ? '🔊' : '🔇';
    sfxBtn.classList.toggle('active', prefs.sfxEnabled);
  }

  applyNoteUI();
  applyWaterReminder(prefs.waterReminder, false);
  syncMusicVisual();
  svgPet.setNightLamp(isNightLampTime());

  if (isTauri && prefs.winPos) {
    void invoke('set_window_position', { x: prefs.winPos.x, y: prefs.winPos.y }).catch(() => {});
  }
}

function markActivity(showWakeBubble = true): void {
  lastActivityAt = Date.now();
  if (sleepingSince !== null) {
    const sleptMs = Date.now() - sleepingSince;
    sleepingSince = null;
    petStage.classList.remove('is-sleeping');
    if (svgPet.getMood() === 'sleepy') {
      svgPet.setMood('idle');
    }
    syncMusicVisual();
    if (showWakeBubble && sleptMs > 25000) {
      showBubble(getWakeLine(), 3200);
    }
  }
}

function updateTypingHeat(): void {
  const now = Date.now();
  recentKeyTimestamps = recentKeyTimestamps.filter((t) => now - t <= 4000);
  const count = recentKeyTimestamps.length;
  const nextHeat: 0 | 1 | 2 = count >= 22 ? 2 : count >= 11 ? 1 : 0;

  if (nextHeat !== currentHeatLevel) {
    currentHeatLevel = nextHeat;
    svgPet.setHeatLevel(nextHeat);
    if (nextHeat === 2 && now - lastFlowBubbleAt > 45_000) {
      lastFlowBubbleAt = now;
      showBubble(getFlowLine(), 3400);
    }
  }
}

function handleInputActivity(kind: 'key' | 'click', hotkey?: string): void {
  markActivity(true);

  if (kind === 'key') {
    dailyStats.keys += 1;
    recentKeyTimestamps.push(Date.now());
    updateTypingHeat();

    if (!live2d.isActive()) {
      svgPet.tapPaw();
    }
    if (sound.isSfxEnabled()) {
      ignoreSelfAudioUntil = Date.now() + 260;
      sound.playSoftKey();
    }

    // 组合键彩蛋检测
    const now = Date.now();
    if (hotkey === 'copy' || hotkey === 'paste') {
      copyPasteStreak += 1;
      backspaceStreak = 0;
      if (copyPasteStreak >= 4 && now - lastHotkeyBubbleAt > 60_000) {
        copyPasteStreak = 0;
        lastHotkeyBubbleAt = now;
        showBubble(getCopyPasteLine(), 3800);
      }
    } else if (hotkey === 'backspace') {
      backspaceStreak += 1;
      copyPasteStreak = 0;
      if (backspaceStreak >= 10 && now - lastHotkeyBubbleAt > 60_000) {
        backspaceStreak = 0;
        lastHotkeyBubbleAt = now;
        showBubble(getBackspaceLine(), 3800);
      }
    } else {
      backspaceStreak = 0;
    }

    const milestone = getMilestoneReward(dailyStats.keys);
    if (milestone) {
      profile.fish += milestone.fish;
      saveProfile(profile);
      sound.playChime();
      svgPet.setMood('happy', 3200);
      showBubble(milestone.line, 4800);
      spawnSparkle(appEl.clientWidth / 2, appEl.clientHeight / 2 - 28, '🐟');
    }
  } else {
    dailyStats.clicks += 1;
    if (!live2d.isActive()) {
      svgPet.tapMouse();
    }
  }

  saveDailyStats(dailyStats);
}

function showToolbar(): void {
  if (toolbarHideTimer) {
    window.clearTimeout(toolbarHideTimer);
    toolbarHideTimer = null;
  }
  toolbar.classList.remove('hidden');
}

function scheduleHideToolbar(): void {
  if (toolbarHideTimer) window.clearTimeout(toolbarHideTimer);
  toolbarHideTimer = window.setTimeout(() => {
    if (!toolbar.matches(':hover') && !petStage.matches(':hover')) {
      toolbar.classList.add('hidden');
    }
  }, 900);
}

// 悬停显示悬浮工具条
petStage.addEventListener('mouseenter', showToolbar);
petStage.addEventListener('mouseleave', scheduleHideToolbar);
toolbar.addEventListener('mouseenter', showToolbar);
toolbar.addEventListener('mouseleave', scheduleHideToolbar);
petStage.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  showToolbar();
});

// 拖拽与点击互动（区分短按点击和“拎起”拖拽）
let pointerDownPos: { x: number; y: number } | null = null;
let didDrag = false;
let isDraggingPet = false;

petStage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  didDrag = false;
});

petStage.addEventListener('pointermove', async (e) => {
  if (!pointerDownPos || didDrag) return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (dist > 6) {
    didDrag = true;
    isDraggingPet = true;
    lastClickThrough = false;
    petStage.classList.add('is-dragging');
    svgPet.setDragging(true);
    if (isTauri) {
      try {
        await invoke('start_drag_main_window');
        const [wx, wy] = await invoke<[number, number]>('get_window_position');
        prefs.winPos = { x: wx, y: wy };
        savePrefs(prefs);
      } catch {
        // ignore
      }
    }
    // Windows 原生拖拽会接管重绘，松手后短暂保留慌张表情再 Q 弹落地，视觉更明显
    window.setTimeout(() => {
      petStage.classList.remove('is-dragging');
      svgPet.setDragging(false);
      isDraggingPet = false;
    }, 420);
    pointerDownPos = null;
  }
});

petStage.addEventListener('pointerup', (e) => {
  if (!pointerDownPos) return;
  const target = e.target as HTMLElement | null;
  const hit = target?.dataset?.hit;

  if (!didDrag) {
    markActivity(false);
    if (live2d.isActive()) {
      live2d.tap();
      sound.playPurr();
      showBubble(getPatLine());
      spawnSparkle(e.clientX, e.clientY, '💗');
    } else if (hit === 'head') {
      svgPet.setMood('happy', 2200);
      sound.playPurr();
      addExp(2);
      showBubble(getPatLine());
      spawnSparkle(e.clientX, e.clientY, '💗');
    } else {
      svgPet.setMood('surprised', 1500);
      sound.playPop();
      showBubble(getPokeLine());
      spawnSparkle(e.clientX, e.clientY, '✨');
    }
  }
  pointerDownPos = null;
});

window.addEventListener('pointerup', () => {
  pointerDownPos = null;
});
window.addEventListener('pointercancel', () => {
  pointerDownPos = null;
});

// 番茄钟动作
function togglePomodoro(btn: HTMLButtonElement): void {
  if (pomodoroInterval) {
    window.clearInterval(pomodoroInterval);
    pomodoroInterval = null;
    pomodoroSeconds = 0;
    statusPill.classList.add('hidden');
    btn.classList.remove('active');
    svgPet.setFocusMode(false);
    showBubble('番茄钟已暂停，休息一下吧~');
    return;
  }

  pomodoroSeconds = 25 * 60;
  statusText.textContent = formatSeconds(pomodoroSeconds);
  statusPill.classList.remove('hidden');
  btn.classList.add('active');
  svgPet.setFocusMode(true);
  sound.playPop();
  showBubble('开启 25 分钟专注模式，可点 🌧️ 配白噪音哦 🍅');

  pomodoroInterval = window.setInterval(() => {
    pomodoroSeconds -= 1;
    if (pomodoroSeconds <= 0) {
      window.clearInterval(pomodoroInterval!);
      pomodoroInterval = null;
      statusPill.classList.add('hidden');
      btn.classList.remove('active');
      svgPet.setFocusMode(false);
      svgPet.setMood('happy', 4200);
      profile.fish += 2;
      saveProfile(profile);
      addExp(12);
      sound.playChime();
      spawnSparkle(appEl.clientWidth / 2, appEl.clientHeight / 2 - 26, '🐟');
      showBubble('叮咚！25 分钟专注完成，奖励 2 条小鱼干，活动一下吧 🎉', 6000);
    } else {
      statusText.textContent = formatSeconds(pomodoroSeconds);
    }
  }, 1000);
}

// 投喂小鱼干
function feedPet(): void {
  markActivity(false);
  if (profile.fish <= 0) {
    sound.playPop();
    showBubble('小鱼干吃完啦！敲键盘达成里程碑或完成番茄钟会掉落哦 🐟', 4200);
    return;
  }
  profile.fish -= 1;
  saveProfile(profile);
  svgPet.playEatAnimation();
  sound.playEat();
  spawnSparkle(appEl.clientWidth / 2, appEl.clientHeight / 2 - 20, '💗');
  addExp(10);
  showBubble(`${getFeedLine()}（余 ${profile.fish} 条）`, 3600);
}

// 工具条动作分发
toolbar.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.tool-btn');
  if (!btn) return;
  const action = btn.dataset.action;
  const level = getProfileLevel(profile.exp);

  switch (action) {
    case 'feed':
      feedPet();
      break;
    case 'pomodoro':
      togglePomodoro(btn);
      break;
    case 'water':
      applyWaterReminder(!prefs.waterReminder, true);
      break;
    case 'noise': {
      const enabled = sound.toggleWhiteNoise();
      btn.classList.toggle('active', enabled);
      showBubble(enabled ? '已开启轻柔细雨白噪音，安心专注吧 🌧️' : '已关闭白噪音');
      break;
    }
    case 'music':
      prefs.musicManual = !prefs.musicManual;
      savePrefs(prefs);
      syncMusicVisual();
      showBubble(prefs.musicManual ? '戴上耳机，开启听歌律动模式 🎧' : '已退出手动听歌模式');
      break;
    case 'note':
      openNotesWindow(false);
      break;
    case 'accessory': {
      if (live2d.isActive()) {
        showBubble('Live2D 模式下暂不支持 SVG 挂件哦');
      } else {
        const next = svgPet.nextAccessory(level);
        prefs.accessory = next.id;
        savePrefs(prefs);
        sound.playPop();
        showBubble(`挂件切换：${next.name} ✨`);
      }
      break;
    }
    case 'theme': {
      if (live2d.isActive()) {
        showBubble('当前是 Live2D 模式，切回示例宠后可换肤哦');
      } else {
        const name = svgPet.nextTheme(level);
        prefs.themeIndex = svgPet.getThemeIndex();
        savePrefs(prefs);
        sound.playPop();
        showBubble(`已切换皮肤：${name} 🎨`);
      }
      break;
    }
    case 'scale':
      petStage.classList.remove(scaleClasses[prefs.scaleIdx]);
      prefs.scaleIdx = (prefs.scaleIdx + 1) % scaleClasses.length;
      petStage.classList.add(scaleClasses[prefs.scaleIdx]);
      savePrefs(prefs);
      showBubble(`已切换尺寸：${['小巧', '标准', '大号'][prefs.scaleIdx]}`);
      break;
    case 'sfx':
      prefs.sfxEnabled = !prefs.sfxEnabled;
      savePrefs(prefs);
      sound.setSfxEnabled(prefs.sfxEnabled);
      btn.textContent = prefs.sfxEnabled ? '🔊' : '🔇';
      btn.classList.toggle('active', prefs.sfxEnabled);
      if (prefs.sfxEnabled) sound.playPop();
      showBubble(prefs.sfxEnabled ? '已开启轻音效 🔊' : '已静音 🔇');
      break;
    case 'stats':
      markActivity(false);
      showBubble(
        `Lv.${level} · 小鱼干 ${profile.fish} 🐟 | 今日敲击 ${dailyStats.keys} · 点击 ${dailyStats.clicks}`,
        4600
      );
      break;
    case 'live2d':
      live2dModal.classList.remove('hidden');
      live2dInput.focus();
      break;
  }
});

// 点击猫猫头顶便签，直接打开备忘录并定位到置顶项
notePill.addEventListener('click', () => {
  openNotesWindow(true);
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !live2dModal.classList.contains('hidden')) {
    live2dModal.classList.add('hidden');
  }
});

window.addEventListener('storage', (e) => {
  if (e.key === NOTEPAD_STORAGE_KEY) {
    applyNoteUI();
  }
});

// Live2D 弹窗交互
live2dCloseBtn.addEventListener('click', () => {
  live2dModal.classList.add('hidden');
});

live2dResetBtn.addEventListener('click', () => {
  live2d.unload();
  live2dCanvas.classList.add('hidden');
  svgContainer.classList.remove('hidden');
  live2dModal.classList.add('hidden');
  showBubble('已切回极简示例宠 ✨');
});

live2dLoadBtn.addEventListener('click', async () => {
  const url = live2dInput.value.trim();
  if (!url) {
    showBubble('请先输入 model3.json 地址哦');
    return;
  }
  live2dLoadBtn.textContent = '加载中...';
  try {
    svgContainer.classList.add('hidden');
    live2dCanvas.classList.remove('hidden');
    await live2d.load(url);
    live2dModal.classList.add('hidden');
    showBubble('Live2D 模型加载成功！🎉');
  } catch (err) {
    live2d.unload();
    live2dCanvas.classList.add('hidden');
    svgContainer.classList.remove('hidden');
    const msg = err instanceof Error ? err.message : '加载失败';
    showBubble(`加载失败：${msg}`, 5000);
  } finally {
    live2dLoadBtn.textContent = '加载模型';
  }
});

// 智能透明区域鼠标穿透检测
function isPointOnInteractiveUI(localX: number, localY: number): boolean {
  if (
    localX < 0 ||
    localY < 0 ||
    localX > window.innerWidth ||
    localY > window.innerHeight
  ) {
    return false;
  }

  // 弹窗打开时整窗可交互
  if (!live2dModal.classList.contains('hidden')) {
    return true;
  }

  const interactiveEls: HTMLElement[] = [petStage];
  if (!toolbar.classList.contains('hidden')) interactiveEls.push(toolbar);
  if (!notePill.classList.contains('hidden')) interactiveEls.push(notePill);

  for (const el of interactiveEls) {
    const r = el.getBoundingClientRect();
    const pad = el === petStage ? -6 : 4;
    if (
      localX >= r.left - pad &&
      localX <= r.right + pad &&
      localY >= r.top - pad &&
      localY <= r.bottom + pad
    ) {
      return true;
    }
  }
  return false;
}

// 全局鼠标视线跟随 & 智能穿透 & 系统感知
interface CursorInfo {
  x: number;
  y: number;
  win_x: number;
  win_y: number;
  win_w: number;
  win_h: number;
}

interface SystemStatus {
  cpu_percent: number;
  memory_percent: number;
  battery_percent: number | null;
  is_charging: boolean;
  window_title: string;
  scene: string;
  music_detected: boolean;
  audio_peak: number;
}

if (isTauri) {
  listen<{ kind: 'key' | 'click'; hotkey?: string }>('pet://input-activity', (event) => {
    handleInputActivity(event.payload.kind, event.payload.hotkey);
  });

  listen('pet://notes-updated', () => {
    applyNoteUI();
  });

  // 高灵敏度实时音频峰值轮询（220ms，基于 Windows WASAPI 系统主输出）
  window.setInterval(async () => {
    try {
      const peak = await invoke<number>('get_audio_peak');
      const now = Date.now();
      const selfPlaying = sound.isNoiseEnabled() || now < ignoreSelfAudioUntil;

      if (!selfPlaying && peak > 0.008) {
        lastAudioHeardAt = now;
        if (!autoMusicActive) {
          autoMusicActive = true;
          syncMusicVisual();
          if (
            sleepingSince === null &&
            !pomodoroInterval &&
            now - lastAudioBubbleAt > 45_000
          ) {
            lastAudioBubbleAt = now;
            const line = getSceneLine('music');
            if (line) showBubble(line, 3400);
          }
        }
      } else if (autoMusicActive && now - lastAudioHeardAt > 2000) {
        autoMusicActive = false;
        syncMusicVisual();
      }
    } catch {
      // ignore
    }
  }, 220);

  window.setInterval(async () => {
    try {
      const info = await invoke<CursorInfo>('get_cursor_info');
      if (
        lastCursorPos &&
        Math.hypot(info.x - lastCursorPos.x, info.y - lastCursorPos.y) > 12
      ) {
        markActivity(true);
      }
      lastCursorPos = { x: info.x, y: info.y };

      // 透明区自动鼠标穿透，移到宠物/工具栏/便签上自动恢复可点击（拖拽期间禁止切回穿透）
      const localX = info.x - info.win_x;
      const localY = info.y - info.win_y;
      const shouldIgnore = isDraggingPet ? false : !isPointOnInteractiveUI(localX, localY);
      if (shouldIgnore !== lastClickThrough) {
        lastClickThrough = shouldIgnore;
        void invoke('set_click_through', { ignore: shouldIgnore }).catch(() => {});
      }

      if (sleepingSince !== null) {
        svgPet.setLookTarget(0, 0.35);
      } else {
        const centerX = info.win_x + info.win_w / 2;
        const centerY = info.win_y + info.win_h / 2;
        const nx = (info.x - centerX) / 260;
        const ny = (info.y - centerY) / 260;
        svgPet.setLookTarget(nx, ny);
        const stageRect = petStage.getBoundingClientRect();
        live2d.focus(localX - stageRect.left, localY - stageRect.top);
      }
    } catch {
      // ignore polling errors
    }
  }, 60);

  // 每 5 秒轮询系统状态（CPU / 内存 / 电量 / 前台应用 / 音乐）
  window.setInterval(async () => {
    try {
      const status = await invoke<SystemStatus>('get_system_status');
      const now = Date.now();

      // 1. 系统压力与低电量视觉反馈
      if (status.battery_percent !== null && status.battery_percent <= 20 && !status.is_charging) {
        svgPet.setSystemAlert('low-battery');
        if (now - lastSystemAlertAt > 180_000) {
          lastSystemAlertAt = now;
          showBubble(`电量只剩 ${status.battery_percent}% 啦，快插上电源吧 ⚡`, 4800);
        }
      } else if (status.cpu_percent >= 85 || status.memory_percent >= 90) {
        svgPet.setSystemAlert('hot');
        if (now - lastSystemAlertAt > 120_000) {
          lastSystemAlertAt = now;
          showBubble(
            `电脑好忙呀（CPU ${status.cpu_percent}% · 内存 ${status.memory_percent}%），小键盘都发烫啦 🥵`,
            4600
          );
        }
      } else {
        svgPet.setSystemAlert('none');
      }

      // 2. 前台应用切换场景感知（音乐状态已由 220ms WASAPI 实时接管）
      svgPet.setAutoSunglasses(status.scene === 'media');
      if (
        status.scene !== lastScene &&
        status.scene !== 'idle' &&
        status.scene !== 'music' &&
        !pomodoroInterval &&
        sleepingSince === null &&
        now - lastSceneBubbleAt > 45_000
      ) {
        const line = getSceneLine(status.scene);
        if (line) {
          lastSceneBubbleAt = now;
          showBubble(line, 4000);
        }
      }
      lastScene = status.scene;
    } catch {
      // ignore
    }
  }, 3000);
} else {
  // 浏览器预览模式降级
  window.addEventListener('keydown', (e) => {
    const hotkey =
      e.ctrlKey && e.key.toLowerCase() === 'c'
        ? 'copy'
        : e.ctrlKey && e.key.toLowerCase() === 'v'
          ? 'paste'
          : e.key === 'Backspace'
            ? 'backspace'
            : undefined;
    handleInputActivity('key', hotkey);
  });
  window.addEventListener('mousedown', () => handleInputActivity('click'));
  window.addEventListener('mousemove', (e) => {
    markActivity(true);
    const rect = petStage.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    svgPet.setLookTarget((e.clientX - cx) / 220, (e.clientY - cy) / 220);
    live2d.focus(e.clientX - rect.left, e.clientY - rect.top);
  });
}

// 定时冷却打字热力
window.setInterval(() => {
  if (currentHeatLevel > 0) {
    updateTypingHeat();
  }
}, 1200);

// 定时检查打盹状态 & 深夜小台灯
window.setInterval(() => {
  svgPet.setNightLamp(isNightLampTime());

  if (pomodoroInterval || sleepingSince !== null || live2d.isActive()) return;
  const idleLimitMs = isLateNight() ? 45_000 : 90_000;
  if (Date.now() - lastActivityAt >= idleLimitMs) {
    sleepingSince = Date.now();
    petStage.classList.add('is-sleeping');
    svgPet.setMood('sleepy');
    syncMusicVisual();
    if (isLateNight()) {
      showBubble('夜深啦，我先打个盹，你也早点休息哦 🌙', 4200);
    }
  }
}, 5000);

// 应用持久化偏好 & 初始问候
applyInitialPrefs();

window.setTimeout(() => {
  showBubble(getTimeGreeting(), 4500);
}, 600);

window.setInterval(() => {
  if (bubbleEl.classList.contains('hidden') && !pomodoroInterval && sleepingSince === null) {
    showBubble(getIdleLine(), 3600);
  }
}, 48000);
