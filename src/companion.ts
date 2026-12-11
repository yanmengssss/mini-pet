import type { PetAccessory } from './pet-renderer';

const IDLE_LINES = [
  '今天也要保持好心情呀 ✨',
  '写代码辛苦啦，记得眨眨眼~',
  '我就在角落安静陪着你',
  '鼠标晃来晃去，好好玩',
  '偶尔伸个懒腰会更有灵感哦',
  '点我头顶可以摸摸头，Alt+P 可一键显隐！',
];

const PAT_LINES = [
  '呼噜呼噜~ 好舒服 (*´∀`*)',
  '被摸头啦！能量 +100',
  '嘿嘿，再多摸一下嘛~',
  '心情瞬间变好了！',
];

const POKE_LINES = [
  '哎呀！不要突然戳我啦 >_<',
  '痒痒的！哈哈',
  '干嘛呀，我在认真值班呢',
  '收到收到，随时待命！',
];

const WAKE_LINES = [
  '唔…我醒啦！继续陪你 ✨',
  '伸个懒腰，满血复活！',
  '哎呀刚刚打了个小盹~',
];

const FEED_LINES = [
  '吧唧吧唧~ 小鱼干真香！🐟',
  '哇！最喜欢小鱼干啦，谢谢你 💗',
  '一口闷！干劲满满继续陪你~',
  '好吃到尾巴都在转圈圈 ✨',
];

const FLOW_LINES = [
  '手速起飞！键盘都要冒火星啦 🔥',
  '进入心流状态！这波输出太猛了 ⚡',
  '噼里啪啦！RGB 战神模式启动 🌈',
];

const COPY_PASTE_LINES = [
  'Ctrl+C / V 丝滑连招，CV 工程师上线~',
  '复制粘贴大法好，效率直接拉满 ✨',
  '刚刚是不是又优雅地复用了一段代码？',
];

const BACKSPACE_LINES = [
  '删掉重写也没关系，灵感正在路上！',
  '退格键辛苦啦，慢一点想也不急~',
];

const SCENE_LINES: Record<string, string[]> = {
  coding: [
    '写代码辛苦啦，我在旁边帮你盯 Bug 💻',
    '这行代码写得很优雅哦，加油！',
  ],
  media: [
    '摸鱼看剧/打游戏时间！墨镜一戴谁都不爱 😎',
    '劳逸结合很棒，我也跟着看一会儿~',
  ],
  music: [
    '检测到好听的音乐！戴上耳机一起摇摆 🎧',
    '这首歌节奏不错，尾巴忍不住跟着晃 ♪',
  ],
  chat: [
    '叮咚~ 正在聊天呀，我竖起耳朵吃个瓜 🍉',
  ],
};

const MILESTONE_LINES: Record<number, string> = {
  100: '今日敲击破 100 次！奖励 1 条小鱼干 🐟',
  500: '今日敲击 500 次！节奏很稳，小鱼干 +1 🐟',
  1000: '今日破 1000 次！键盘冒烟啦 🔥 小鱼干 +2 🐟',
  2000: '2000 次达成！记得活动手腕，小鱼干 +2 🐟',
  5000: '5000 次！高产大神，小鱼干 +3 🐟',
  10000: '10000 次达成！封神啦 🏆 小鱼干 +5 🐟',
};

const MILESTONE_FISH: Record<number, number> = {
  100: 1,
  500: 1,
  1000: 2,
  2000: 2,
  5000: 3,
  10000: 5,
};

export interface DailyStats {
  date: string;
  keys: number;
  clicks: number;
}

export interface PetProfile {
  fish: number;
  exp: number;
}

export interface PetPrefs {
  themeIndex: number;
  scaleIdx: number;
  accessory: PetAccessory;
  sfxEnabled: boolean;
  waterReminder: boolean;
  musicManual: boolean;
  note: string;
  winPos: { x: number; y: number } | null;
}

const STATS_KEY = 'minipet_daily_stats_v1';
const PROFILE_KEY = 'minipet_profile_v1';
const PREFS_KEY = 'minipet_prefs_v1';

function todayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadDailyStats(): DailyStats {
  const today = todayKey();
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DailyStats;
      if (parsed.date === today) {
        return { date: today, keys: parsed.keys || 0, clicks: parsed.clicks || 0 };
      }
    }
  } catch {
    // ignore storage error
  }
  return { date: today, keys: 0, clicks: 0 };
}

export function saveDailyStats(stats: DailyStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

export function loadProfile(): PetProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PetProfile>;
      return {
        fish: typeof parsed.fish === 'number' ? parsed.fish : 3,
        exp: typeof parsed.exp === 'number' ? parsed.exp : 0,
      };
    }
  } catch {
    // ignore
  }
  return { fish: 3, exp: 0 };
}

export function saveProfile(profile: PetProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function getProfileLevel(exp: number): number {
  if (exp >= 160) return 4;
  if (exp >= 80) return 3;
  if (exp >= 30) return 2;
  return 1;
}

export function loadPrefs(): PetPrefs {
  const defaults: PetPrefs = {
    themeIndex: 0,
    scaleIdx: 1,
    accessory: 'none',
    sfxEnabled: true,
    waterReminder: false,
    musicManual: false,
    note: '',
    winPos: null,
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PetPrefs>;
      return {
        ...defaults,
        ...parsed,
      };
    }
  } catch {
    // ignore
  }
  return defaults;
}

export function savePrefs(prefs: PetPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function getMilestoneReward(keys: number): { line: string; fish: number } | null {
  const line = MILESTONE_LINES[keys];
  if (!line) return null;
  return { line, fish: MILESTONE_FISH[keys] ?? 1 };
}

export function isLateNight(): boolean {
  const h = new Date().getHours();
  return h >= 23 || h < 5;
}

export function isNightLampTime(): boolean {
  const h = new Date().getHours();
  return h >= 20 || h < 6;
}

export function getWakeLine(): string {
  return pickRandom(WAKE_LINES);
}

export function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了，小台灯已为你点亮，早点休息哦 🌙';
  if (hour < 11) return '早安！今天也要元气满满 ☀️';
  if (hour < 14) return '中午好，记得按时吃午饭 🍱';
  if (hour < 18) return '下午好，喝口水继续加油 ☕';
  if (hour < 22) return '晚上好，辛苦一天啦 🌆';
  return '已经很晚啦，注意护眼哦 🌙';
}

export function pickRandom(list: string[]): string {
  return list[Math.floor(Math.random() * list.length)];
}

export function getIdleLine(): string {
  return pickRandom(IDLE_LINES);
}

export function getPatLine(): string {
  return pickRandom(PAT_LINES);
}

export function getPokeLine(): string {
  return pickRandom(POKE_LINES);
}

export function getFeedLine(): string {
  return pickRandom(FEED_LINES);
}

export function getFlowLine(): string {
  return pickRandom(FLOW_LINES);
}

export function getCopyPasteLine(): string {
  return pickRandom(COPY_PASTE_LINES);
}

export function getBackspaceLine(): string {
  return pickRandom(BACKSPACE_LINES);
}

export function getSceneLine(scene: string): string | null {
  const pool = SCENE_LINES[scene];
  return pool ? pickRandom(pool) : null;
}

export function formatSeconds(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
