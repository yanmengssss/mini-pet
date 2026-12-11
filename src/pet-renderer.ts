export type PetMood = 'idle' | 'happy' | 'surprised' | 'focus' | 'sleepy' | 'panic' | 'eating';
export type PetAccessory = 'none' | 'headphones' | 'crown' | 'bow' | 'sunglasses';
export type SystemAlert = 'none' | 'hot' | 'low-battery';

export interface PetTheme {
  name: string;
  body: string;
  stroke: string;
  earInner: string;
  blush: string;
  eye: string;
  accent: string;
  desk: string;
  kbBody: string;
  kbKey: string;
  unlockLevel?: number;
}

export const PET_ACCESSORIES: { id: PetAccessory; name: string; unlockLevel?: number }[] = [
  { id: 'none', name: '无挂件' },
  { id: 'headphones', name: '猫耳耳机' },
  { id: 'bow', name: '蝴蝶结' },
  { id: 'sunglasses', name: '酷酷墨镜', unlockLevel: 2 },
  { id: 'crown', name: '小皇冠', unlockLevel: 3 },
];

export const PET_THEMES: PetTheme[] = [
  {
    name: '奶霜白',
    body: '#FFFDF9',
    stroke: '#3A3E52',
    earInner: '#FFD6DF',
    blush: '#FF9EB5',
    eye: '#2D3142',
    accent: '#FFD166',
    desk: '#F4F1EA',
    kbBody: '#E7E4DC',
    kbKey: '#FFFFFF',
  },
  {
    name: '薄荷奶',
    body: '#EEFBF5',
    stroke: '#2F4858',
    earInner: '#B8F0D8',
    blush: '#FFADAD',
    eye: '#264653',
    accent: '#52B788',
    desk: '#E6F4EE',
    kbBody: '#CFE9DD',
    kbKey: '#F8FFFC',
  },
  {
    name: '樱花粉',
    body: '#FFF0F5',
    stroke: '#5C3D4E',
    earInner: '#FFC2D6',
    blush: '#FF759F',
    eye: '#4A2C3B',
    accent: '#FF85A1',
    desk: '#FCE7EF',
    kbBody: '#F4D0DE',
    kbKey: '#FFF8FB',
  },
  {
    name: '暗夜猫',
    body: '#323648',
    stroke: '#1B1E2B',
    earInner: '#6D6875',
    blush: '#E5989B',
    eye: '#FFE8A3',
    accent: '#8ECAE6',
    desk: '#2A2D3D',
    kbBody: '#202331',
    kbKey: '#43485E',
  },
  {
    name: '抹茶布丁',
    body: '#F4F8E8',
    stroke: '#3D4F35',
    earInner: '#F9D8B6',
    blush: '#F4A28C',
    eye: '#2E3D28',
    accent: '#8CB369',
    desk: '#E9F0DA',
    kbBody: '#D5E2BE',
    kbKey: '#FAFCF4',
    unlockLevel: 2,
  },
  {
    name: '星空蓝',
    body: '#EBF4FF',
    stroke: '#2B3A67',
    earInner: '#C3DAFE',
    blush: '#F6ADCF',
    eye: '#1E2A4A',
    accent: '#63B3ED',
    desk: '#E1ECFA',
    kbBody: '#C7DCF5',
    kbKey: '#F7FBFF',
    unlockLevel: 3,
  },
];

const RGB_COLORS = ['#FF6B6B', '#FFD166', '#06D6A0', '#4CC9F0', '#B388FF', '#FF85A1'];

export class SvgPetRenderer {
  private container: HTMLElement;
  private themeIndex = 0;
  private accessory: PetAccessory = 'none';
  private mood: PetMood = 'idle';
  private moodTimer: number | null = null;
  private blinkTimer: number | null = null;

  private focusEnabled = false;
  private waterCupVisible = false;
  private nightLampVisible = false;
  private musicMode = false;
  private autoSunglasses = false;
  private heatLevel: 0 | 1 | 2 = 0;
  private systemAlert: SystemAlert = 'none';
  private dragging = false;

  private targetLookX = 0;
  private targetLookY = 0;
  private currentLookX = 0;
  private currentLookY = 0;
  private rafId: number | null = null;

  private svgRoot: SVGSVGElement | null = null;
  private faceGroup: SVGGElement | null = null;
  private mouseGroup: SVGGElement | null = null;
  private mouseBtnLeft: SVGPathElement | null = null;
  private pupilLeft: SVGCircleElement | null = null;
  private pupilRight: SVGCircleElement | null = null;
  private eyesNormal: SVGGElement | null = null;
  private eyesHappy: SVGGElement | null = null;
  private eyesBlink: SVGGElement | null = null;
  private eyesSleepy: SVGGElement | null = null;
  private eyesPanic: SVGGElement | null = null;
  private zzzGroup: SVGGElement | null = null;
  private musicNotesGroup: SVGGElement | null = null;
  private heatFlameGroup: SVGGElement | null = null;
  private sweatGroup: SVGGElement | null = null;
  private batteryBadge: SVGGElement | null = null;
  private fishProp: SVGGElement | null = null;
  private waterCupProp: SVGGElement | null = null;
  private nightLampProp: SVGGElement | null = null;
  private kbFrame: SVGRectElement | null = null;
  private earLeft: SVGGElement | null = null;
  private earRight: SVGGElement | null = null;
  private pawLeft: SVGEllipseElement | null = null;
  private pawRight: SVGEllipseElement | null = null;
  private leftKeys: SVGRectElement[] = [];
  private rightKeys: SVGRectElement[] = [];
  private lastPawSide: 'left' | 'right' = 'right';
  private pawTimers: { left?: number; right?: number; click?: number } = {};
  private mouthNormal: SVGPathElement | null = null;
  private mouthHappy: SVGPathElement | null = null;
  private mouthSurprised: SVGCircleElement | null = null;
  private mouthEating: SVGPathElement | null = null;
  private focusGlasses: SVGGElement | null = null;
  private accHeadphones: SVGGElement | null = null;
  private accCrown: SVGGElement | null = null;
  private accBow: SVGGElement | null = null;
  private accSunglasses: SVGGElement | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.render();
    this.startLoop();
    this.scheduleBlink();
  }

  public getThemeIndex(): number {
    return this.themeIndex;
  }

  public getThemeName(): string {
    return PET_THEMES[this.themeIndex].name;
  }

  public setThemeIndex(idx: number): string {
    const safe = ((idx % PET_THEMES.length) + PET_THEMES.length) % PET_THEMES.length;
    this.themeIndex = safe;
    this.render();
    return this.getThemeName();
  }

  public nextTheme(maxUnlockedLevel = 99): string {
    const available = PET_THEMES.map((t, i) => ({ t, i })).filter(
      ({ t }) => !t.unlockLevel || t.unlockLevel <= maxUnlockedLevel
    );
    const curPos = available.findIndex((item) => item.i === this.themeIndex);
    const next = available[(curPos + 1) % available.length];
    this.themeIndex = next ? next.i : 0;
    this.render();
    return this.getThemeName();
  }

  public getAccessory(): PetAccessory {
    return this.accessory;
  }

  public setAccessory(acc: PetAccessory): void {
    this.accessory = acc;
    this.applyPropVisuals();
  }

  public nextAccessory(maxUnlockedLevel = 99): { id: PetAccessory; name: string } {
    const available = PET_ACCESSORIES.filter(
      (item) => !item.unlockLevel || item.unlockLevel <= maxUnlockedLevel
    );
    const curIdx = available.findIndex((item) => item.id === this.accessory);
    const next = available[(curIdx + 1) % available.length] ?? available[0];
    this.accessory = next.id;
    this.applyPropVisuals();
    return next;
  }

  public setLookTarget(nx: number, ny: number): void {
    this.targetLookX = Math.max(-1, Math.min(1, nx));
    this.targetLookY = Math.max(-1, Math.min(1, ny));
  }

  public getMood(): PetMood {
    return this.mood;
  }

  public setMood(mood: PetMood, durationMs?: number): void {
    this.mood = mood;
    if (this.moodTimer) {
      window.clearTimeout(this.moodTimer);
      this.moodTimer = null;
    }
    this.applyMoodVisuals();

    if (durationMs && mood !== 'idle' && mood !== 'focus' && mood !== 'sleepy' && mood !== 'panic') {
      this.moodTimer = window.setTimeout(() => {
        if (!this.dragging) {
          this.mood = 'idle';
          this.applyMoodVisuals();
        }
      }, durationMs);
    }
  }

  public setDragging(dragging: boolean): void {
    this.dragging = dragging;
    if (dragging) {
      this.setMood('panic');
    } else {
      if (this.mood === 'panic') {
        this.setMood('idle');
      }
      if (this.svgRoot) {
        this.svgRoot.classList.remove('pet-land-bounce');
        void this.svgRoot.getBoundingClientRect();
        this.svgRoot.classList.add('pet-land-bounce');
        window.setTimeout(() => this.svgRoot?.classList.remove('pet-land-bounce'), 420);
      }
    }
  }

  public setHeatLevel(level: 0 | 1 | 2): void {
    if (this.heatLevel === level) return;
    this.heatLevel = level;
    this.applyPropVisuals();
  }

  public setWaterCup(visible: boolean): void {
    this.waterCupVisible = visible;
    this.applyPropVisuals();
  }

  public setNightLamp(visible: boolean): void {
    this.nightLampVisible = visible;
    this.applyPropVisuals();
  }

  public setMusicMode(enabled: boolean): void {
    this.musicMode = enabled;
    this.applyPropVisuals();
  }

  public setAutoSunglasses(enabled: boolean): void {
    this.autoSunglasses = enabled;
    this.applyPropVisuals();
  }

  public setSystemAlert(alert: SystemAlert): void {
    this.systemAlert = alert;
    this.applyPropVisuals();
  }

  public playEatAnimation(): void {
    this.setMood('eating', 2100);
    if (this.fishProp) {
      this.fishProp.style.display = 'block';
      this.fishProp.classList.remove('fish-eat');
      void this.fishProp.getBoundingClientRect();
      this.fishProp.classList.add('fish-eat');
      window.setTimeout(() => {
        if (this.fishProp) {
          this.fishProp.style.display = 'none';
          this.fishProp.classList.remove('fish-eat');
        }
      }, 2100);
    }
  }

  public tapPaw(side?: 'left' | 'right'): void {
    const nextSide = side ?? (this.lastPawSide === 'left' ? 'right' : 'left');
    this.lastPawSide = nextSide;
    const t = PET_THEMES[this.themeIndex];

    const paw = nextSide === 'left' ? this.pawLeft : this.pawRight;
    const ear = nextSide === 'left' ? this.earLeft : this.earRight;
    const earClass = nextSide === 'left' ? 'ear-twitch-left' : 'ear-twitch-right';
    const keyPool = nextSide === 'left' ? this.leftKeys : this.rightKeys;
    const activeKey = keyPool.length > 0 ? keyPool[Math.floor(Math.random() * keyPool.length)] : null;

    if (paw) {
      paw.classList.remove('paw-click');
      paw.classList.add('paw-tap');
    }
    if (ear) {
      ear.classList.add(earClass);
    }
    if (activeKey) {
      activeKey.classList.add('key-active');
      const fill =
        this.heatLevel === 2
          ? RGB_COLORS[Math.floor(Math.random() * RGB_COLORS.length)]
          : t.accent;
      activeKey.setAttribute('fill', fill);
    }

    if (this.pawTimers[nextSide]) {
      window.clearTimeout(this.pawTimers[nextSide]);
    }
    this.pawTimers[nextSide] = window.setTimeout(() => {
      paw?.classList.remove('paw-tap');
      ear?.classList.remove(earClass);
      if (activeKey) {
        activeKey.classList.remove('key-active');
        activeKey.setAttribute('fill', t.kbKey);
      }
    }, 110);
  }

  public tapMouse(): void {
    const t = PET_THEMES[this.themeIndex];
    if (this.pawRight) {
      this.pawRight.classList.remove('paw-tap');
      this.pawRight.classList.add('paw-click');
    }
    if (this.earRight) {
      this.earRight.classList.add('ear-twitch-right');
    }
    if (this.mouseBtnLeft) {
      this.mouseBtnLeft.setAttribute('fill', t.accent);
    }

    if (this.pawTimers.click) {
      window.clearTimeout(this.pawTimers.click);
    }
    this.pawTimers.click = window.setTimeout(() => {
      this.pawRight?.classList.remove('paw-click');
      this.earRight?.classList.remove('ear-twitch-right');
      this.mouseBtnLeft?.setAttribute('fill', t.kbKey);
    }, 130);
  }

  public setFocusMode(enabled: boolean): void {
    this.focusEnabled = enabled;
    if (this.focusGlasses) {
      this.focusGlasses.style.opacity = enabled ? '1' : '0';
    }
  }

  public destroy(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.blinkTimer) clearTimeout(this.blinkTimer);
    if (this.moodTimer) clearTimeout(this.moodTimer);
  }

  private render(): void {
    const t = PET_THEMES[this.themeIndex];
    const isDark = this.themeIndex === 3;
    const highlightColor = isDark ? '#FFF7D6' : '#FFFFFF';

    this.container.innerHTML = `
      <svg class="pet-svg" viewBox="0 0 220 210" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="pet-shadow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="rgba(31,38,66,0.22)" />
            <stop offset="100%" stop-color="rgba(31,38,66,0)" />
          </radialGradient>
          <radialGradient id="lamp-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="rgba(255, 224, 130, 0.55)" />
            <stop offset="100%" stop-color="rgba(255, 224, 130, 0)" />
          </radialGradient>
        </defs>

        <!-- 底部柔和投影 -->
        <ellipse cx="110" cy="197" rx="84" ry="9" fill="url(#pet-shadow)" />

        <!-- 深夜暖黄小台灯（背景层） -->
        <g id="prop-night-lamp" style="display:none;">
          <circle cx="28" cy="116" r="28" fill="url(#lamp-glow)" class="lamp-halo" />
          <path d="M 22 152 L 22 124 Q 22 114 31 114" fill="none" stroke="${t.stroke}" stroke-width="3" stroke-linecap="round" />
          <path d="M 24 114 L 38 114 L 35 123 L 27 123 Z" fill="#FFE082" stroke="${t.stroke}" stroke-width="2.2" stroke-linejoin="round" />
          <rect x="16" y="149" width="14" height="4" rx="2" fill="${t.stroke}" />
        </g>

        <!-- 宠物上半身（呼吸漂浮） -->
        <g class="pet-float">
          <!-- 尾巴 -->
          <path
            class="pet-tail"
            d="M 158 134 C 184 130, 192 104, 178 92 C 170 85, 162 94, 168 102 C 174 110, 168 122, 156 124"
            fill="${t.body}"
            stroke="${t.stroke}"
            stroke-width="4.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />

          <!-- 左耳 -->
          <g id="ear-left" class="pet-ear">
            <path
              d="M 62 68 L 52 26 C 51 21, 57 18, 62 21 L 92 44 Z"
              fill="${t.body}"
              stroke="${t.stroke}"
              stroke-width="4.5"
              stroke-linejoin="round"
            />
            <path d="M 64 58 L 59 33 L 81 47 Z" fill="${t.earInner}" />
          </g>

          <!-- 右耳 -->
          <g id="ear-right" class="pet-ear">
            <path
              d="M 158 68 L 168 26 C 169 21, 163 18, 158 21 L 128 44 Z"
              fill="${t.body}"
              stroke="${t.stroke}"
              stroke-width="4.5"
              stroke-linejoin="round"
            />
            <path d="M 156 58 L 161 33 L 139 47 Z" fill="${t.earInner}" />
          </g>

          <!-- 麻薯身体主体 -->
          <path
            data-hit="body"
            d="M 110 38 C 154 38, 176 70, 174 112 C 172 146, 148 164, 110 164 C 72 164, 48 146, 46 112 C 44 70, 66 38, 110 38 Z"
            fill="${t.body}"
            stroke="${t.stroke}"
            stroke-width="4.5"
          />

          <!-- 头顶可摸区域（透明热区） -->
          <ellipse data-hit="head" cx="110" cy="54" rx="44" ry="22" fill="transparent" style="cursor:pointer;" />

          <!-- 额头小呆毛/花纹 -->
          <path
            d="M 102 40 Q 110 48 118 40"
            fill="none"
            stroke="${t.accent}"
            stroke-width="4"
            stroke-linecap="round"
          />

          <!-- 挂件：猫耳耳机 -->
          <g id="acc-headphones" style="display:none;">
            <path d="M 48 92 C 48 40, 172 40, 172 92" fill="none" stroke="${t.stroke}" stroke-width="5.5" stroke-linecap="round" />
            <path d="M 52 88 C 52 45, 168 45, 168 88" fill="none" stroke="${t.accent}" stroke-width="2.5" stroke-linecap="round" />
            <rect x="38" y="82" width="14" height="28" rx="7" fill="${t.accent}" stroke="${t.stroke}" stroke-width="3" />
            <rect x="168" y="82" width="14" height="28" rx="7" fill="${t.accent}" stroke="${t.stroke}" stroke-width="3" />
          </g>

          <!-- 挂件：小皇冠 -->
          <g id="acc-crown" style="display:none;">
            <path d="M 90 40 L 94 22 L 104 32 L 110 18 L 116 32 L 126 22 L 130 40 Z" fill="#FFD166" stroke="${t.stroke}" stroke-width="2.6" stroke-linejoin="round" />
            <circle cx="110" cy="31" r="2.2" fill="#FF6B6B" />
          </g>

          <!-- 挂件：蝴蝶结 -->
          <g id="acc-bow" style="display:none;">
            <path d="M 140 52 L 127 44 L 129 60 Z" fill="#FF85A1" stroke="${t.stroke}" stroke-width="2.2" stroke-linejoin="round" />
            <path d="M 140 52 L 154 46 L 151 62 Z" fill="#FF85A1" stroke="${t.stroke}" stroke-width="2.2" stroke-linejoin="round" />
            <circle cx="140" cy="53" r="4" fill="#FFD166" stroke="${t.stroke}" stroke-width="2" />
          </g>

          <!-- 面部跟随组 -->
          <g id="pet-face">
            <!-- 腮红 -->
            <ellipse cx="72" cy="106" rx="10" ry="6" fill="${t.blush}" opacity="0.55" />
            <ellipse cx="148" cy="106" rx="10" ry="6" fill="${t.blush}" opacity="0.55" />

            <!-- 正常眼睛 -->
            <g id="eyes-normal">
              <circle id="pupil-left" cx="86" cy="94" r="7.5" fill="${t.eye}" />
              <circle cx="83.5" cy="91.2" r="2.6" fill="${highlightColor}" />

              <circle id="pupil-right" cx="134" cy="94" r="7.5" fill="${t.eye}" />
              <circle cx="131.5" cy="91.2" r="2.6" fill="${highlightColor}" />
            </g>

            <!-- 开心弯弯眼 -->
            <g id="eyes-happy" style="display:none;">
              <path d="M 77 96 Q 86 85 95 96" fill="none" stroke="${t.eye}" stroke-width="4" stroke-linecap="round" />
              <path d="M 125 96 Q 134 85 143 96" fill="none" stroke="${t.eye}" stroke-width="4" stroke-linecap="round" />
            </g>

            <!-- 眨眼 -->
            <g id="eyes-blink" style="display:none;">
              <path d="M 78 94 L 94 94" fill="none" stroke="${t.eye}" stroke-width="3.6" stroke-linecap="round" />
              <path d="M 126 94 L 142 94" fill="none" stroke="${t.eye}" stroke-width="3.6" stroke-linecap="round" />
            </g>

            <!-- 打盹闭眼 -->
            <g id="eyes-sleepy" style="display:none;">
              <path d="M 77 94 Q 86 102 95 94" fill="none" stroke="${t.eye}" stroke-width="3.6" stroke-linecap="round" />
              <path d="M 125 94 Q 134 102 143 94" fill="none" stroke="${t.eye}" stroke-width="3.6" stroke-linecap="round" />
            </g>

            <!-- 被拎起慌张眼 >_< -->
            <g id="eyes-panic" style="display:none;">
              <path d="M 78 88 L 92 94 L 78 100" fill="none" stroke="${t.eye}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M 142 88 L 128 94 L 142 100" fill="none" stroke="${t.eye}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" />
            </g>

            <!-- 专注眼镜（番茄钟开启时显示） -->
            <g id="focus-glasses" style="opacity:${this.focusEnabled ? '1' : '0'}; transition: opacity 0.25s ease;">
              <circle cx="86" cy="94" r="14" fill="rgba(255,255,255,0.18)" stroke="${t.stroke}" stroke-width="2.6" />
              <circle cx="134" cy="94" r="14" fill="rgba(255,255,255,0.18)" stroke="${t.stroke}" stroke-width="2.6" />
              <path d="M 100 94 L 120 94" stroke="${t.stroke}" stroke-width="2.6" />
            </g>

            <!-- 酷酷墨镜（挂件或摸鱼看视频自动戴上） -->
            <g id="acc-sunglasses" style="display:none;">
              <rect x="69" y="84" width="33" height="19" rx="6" fill="#222638" stroke="${t.stroke}" stroke-width="2.4" />
              <rect x="118" y="84" width="33" height="19" rx="6" fill="#222638" stroke="${t.stroke}" stroke-width="2.4" />
              <path d="M 102 91 L 118 91" stroke="${t.stroke}" stroke-width="2.8" />
              <path d="M 75 88 L 83 88" stroke="rgba(255,255,255,0.55)" stroke-width="2.2" stroke-linecap="round" />
              <path d="M 124 88 L 132 88" stroke="rgba(255,255,255,0.55)" stroke-width="2.2" stroke-linecap="round" />
            </g>

            <!-- 嘴巴：正常猫嘴 -->
            <path
              id="mouth-normal"
              d="M 102 107 Q 106 112 110 107 Q 114 112 118 107"
              fill="none"
              stroke="${t.stroke}"
              stroke-width="3.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <!-- 嘴巴：开心 -->
            <path
              id="mouth-happy"
              d="M 101 106 Q 110 117 119 106"
              fill="${t.blush}"
              stroke="${t.stroke}"
              stroke-width="3"
              stroke-linecap="round"
              style="display:none;"
            />
            <!-- 嘴巴：惊讶 -->
            <circle
              id="mouth-surprised"
              cx="110"
              cy="110"
              r="4.2"
              fill="${t.blush}"
              stroke="${t.stroke}"
              stroke-width="2.8"
              style="display:none;"
            />
            <!-- 嘴巴：吃小鱼干吧唧 -->
            <path
              id="mouth-eating"
              class="mouth-chew"
              d="M 103 108 Q 110 116 117 108 Z"
              fill="${t.blush}"
              stroke="${t.stroke}"
              stroke-width="2.6"
              style="display:none;"
            />

            <!-- 额头小汗滴（高速打字 / CPU 飙高） -->
            <g id="fx-sweat" style="display:none;">
              <path class="sweat-drop" d="M 155 68 C 159 75, 160 80, 155 82 C 150 80, 151 75, 155 68 Z" fill="#63B3ED" stroke="${t.stroke}" stroke-width="1.6" />
            </g>
          </g>

          <!-- 狂暴心流小火苗 -->
          <g id="fx-flame" style="display:none;">
            <path class="flame-flicker" d="M 110 10 C 117 18, 120 26, 110 31 C 100 26, 103 18, 110 10 Z" fill="#FF6B6B" />
            <path class="flame-flicker" d="M 110 17 C 114 22, 115 27, 110 29 C 105 27, 106 22, 110 17 Z" fill="#FFD166" />
          </g>

          <!-- 打盹 Zzz 特效 -->
          <g id="zzz-group" style="display:none;">
            <text class="zzz-item z1" x="160" y="46" font-size="13">z</text>
            <text class="zzz-item z2" x="172" y="32" font-size="16">Z</text>
            <text class="zzz-item z3" x="184" y="18" font-size="12">z</text>
          </g>

          <!-- 听歌音符特效 -->
          <g id="music-notes" style="display:none;">
            <text class="note-item n1" x="34" y="54" font-size="14">♪</text>
            <text class="note-item n2" x="178" y="48" font-size="15">♫</text>
          </g>

          <!-- 低电量小闪电徽章 -->
          <g id="fx-battery" style="display:none;">
            <rect x="166" y="64" width="24" height="14" rx="4" fill="#FFF3CD" stroke="#E07A5F" stroke-width="2" />
            <path d="M 178 66 L 174 72 L 178 72 L 176 76 L 182 70 L 178 70 Z" fill="#E07A5F" />
          </g>
        </g>

        <!-- 前景极简小桌面 -->
        <rect
          x="16"
          y="150"
          width="188"
          height="44"
          rx="14"
          fill="${t.desk}"
          stroke="${t.stroke}"
          stroke-width="3.4"
        />

        <!-- 喝水提醒小水杯（桌角道具） -->
        <g id="prop-water-cup" style="display:none;">
          <path d="M 186 142 L 198 142 L 196 157 L 188 157 Z" fill="#E0F7FA" stroke="${t.stroke}" stroke-width="2" stroke-linejoin="round" />
          <path d="M 187.5 148 L 196.5 148 L 195.5 156 L 188.5 156 Z" fill="#4DD0E1" />
          <path d="M 192 142 L 195 135" stroke="#FF85A1" stroke-width="2" stroke-linecap="round" />
        </g>

        <!-- 极简机械键盘（面向猫猫视角：空格排靠上贴近猫爪，顶部按键排朝下） -->
        <g id="pet-keyboard">
          <rect
            id="kb-frame"
            x="28"
            y="157"
            width="114"
            height="31"
            rx="7"
            fill="${t.kbBody}"
            stroke="${t.stroke}"
            stroke-width="2.6"
          />
          <!-- 空格排（靠近猫猫） -->
          <rect class="kb-key kb-left" x="34" y="162" width="18" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-left" x="56" y="162" width="54" height="5.5" rx="2.2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="114" y="162" width="22" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />

          <!-- 中间排键帽 -->
          <rect class="kb-key kb-left" x="34" y="170" width="18" height="6" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-left" x="55" y="170" width="13" height="6" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-left" x="71" y="170" width="13" height="6" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="87" y="170" width="13" height="6" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="103" y="170" width="13" height="6" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="119" y="170" width="17" height="6" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />

          <!-- 远离猫猫的一排键帽 -->
          <rect class="kb-key kb-left" x="34" y="178" width="12" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-left" x="49" y="178" width="12" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-left" x="64" y="178" width="12" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="79" y="178" width="12" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="94" y="178" width="12" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="109" y="178" width="12" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
          <rect class="kb-key kb-right" x="124" y="178" width="12" height="5.5" rx="2" fill="${t.kbKey}" stroke="${t.stroke}" stroke-width="1.3" />
        </g>

        <!-- 鼠标垫 + 极简无线鼠标 -->
        <ellipse cx="171" cy="173" rx="23" ry="15" fill="${t.kbBody}" opacity="0.7" />
        <g id="pet-mouse">
          <rect
            x="159"
            y="160"
            width="24"
            height="28"
            rx="12"
            fill="${t.kbKey}"
            stroke="${t.stroke}"
            stroke-width="2.5"
          />
          <path
            id="mouse-btn-left"
            class="mouse-btn"
            d="M 171 176 L 183 176 C 183 184, 179 188, 171 188 Z"
            fill="${t.kbKey}"
            stroke="${t.stroke}"
            stroke-width="1.6"
          />
          <line x1="171" y1="176" x2="171" y2="188" stroke="${t.stroke}" stroke-width="1.8" />
          <line x1="159.5" y1="176" x2="182.5" y2="176" stroke="${t.stroke}" stroke-width="1.6" />
          <rect x="169.3" y="178" width="3.4" height="6" rx="1.6" fill="${t.stroke}" />
        </g>

        <!-- 投喂小鱼干道具 -->
        <g id="prop-fish" style="display:none;">
          <ellipse cx="108" cy="144" rx="13" ry="6.5" fill="#F6AD55" stroke="${t.stroke}" stroke-width="2.2" />
          <path d="M 121 144 L 130 138 L 130 150 Z" fill="#F6AD55" stroke="${t.stroke}" stroke-width="2.2" stroke-linejoin="round" />
          <circle cx="102" cy="143" r="1.5" fill="${t.stroke}" />
        </g>

        <!-- 搭在键盘上方的小爪子 -->
        <ellipse id="paw-left" class="pet-paw" cx="62" cy="153" rx="12" ry="7.5" fill="${t.body}" stroke="${t.stroke}" stroke-width="3.6" />
        <ellipse id="paw-right" class="pet-paw" cx="122" cy="153" rx="12" ry="7.5" fill="${t.body}" stroke="${t.stroke}" stroke-width="3.6" />
      </svg>
    `;

    this.svgRoot = this.container.querySelector('.pet-svg');
    this.faceGroup = this.container.querySelector('#pet-face');
    this.mouseGroup = this.container.querySelector('#pet-mouse');
    this.mouseBtnLeft = this.container.querySelector('#mouse-btn-left');
    this.pupilLeft = this.container.querySelector('#pupil-left');
    this.pupilRight = this.container.querySelector('#pupil-right');
    this.eyesNormal = this.container.querySelector('#eyes-normal');
    this.eyesHappy = this.container.querySelector('#eyes-happy');
    this.eyesBlink = this.container.querySelector('#eyes-blink');
    this.eyesSleepy = this.container.querySelector('#eyes-sleepy');
    this.eyesPanic = this.container.querySelector('#eyes-panic');
    this.zzzGroup = this.container.querySelector('#zzz-group');
    this.musicNotesGroup = this.container.querySelector('#music-notes');
    this.heatFlameGroup = this.container.querySelector('#fx-flame');
    this.sweatGroup = this.container.querySelector('#fx-sweat');
    this.batteryBadge = this.container.querySelector('#fx-battery');
    this.fishProp = this.container.querySelector('#prop-fish');
    this.waterCupProp = this.container.querySelector('#prop-water-cup');
    this.nightLampProp = this.container.querySelector('#prop-night-lamp');
    this.kbFrame = this.container.querySelector('#kb-frame');
    this.earLeft = this.container.querySelector('#ear-left');
    this.earRight = this.container.querySelector('#ear-right');
    this.pawLeft = this.container.querySelector('#paw-left');
    this.pawRight = this.container.querySelector('#paw-right');
    this.leftKeys = Array.from(this.container.querySelectorAll('.kb-left'));
    this.rightKeys = Array.from(this.container.querySelectorAll('.kb-right'));
    this.mouthNormal = this.container.querySelector('#mouth-normal');
    this.mouthHappy = this.container.querySelector('#mouth-happy');
    this.mouthSurprised = this.container.querySelector('#mouth-surprised');
    this.mouthEating = this.container.querySelector('#mouth-eating');
    this.focusGlasses = this.container.querySelector('#focus-glasses');
    this.accHeadphones = this.container.querySelector('#acc-headphones');
    this.accCrown = this.container.querySelector('#acc-crown');
    this.accBow = this.container.querySelector('#acc-bow');
    this.accSunglasses = this.container.querySelector('#acc-sunglasses');

    this.applyMoodVisuals();
    this.applyPropVisuals();
  }

  private applyMoodVisuals(): void {
    if (
      !this.eyesNormal ||
      !this.eyesHappy ||
      !this.mouthNormal ||
      !this.mouthHappy ||
      !this.mouthSurprised
    ) {
      return;
    }
    const isHappy = this.mood === 'happy' || this.mood === 'eating';
    const isSurprised = this.mood === 'surprised';
    const isSleepy = this.mood === 'sleepy';
    const isPanic = this.mood === 'panic';
    const isEating = this.mood === 'eating';

    this.eyesNormal.style.display = isHappy || isSleepy || isPanic ? 'none' : 'block';
    this.eyesHappy.style.display = isHappy ? 'block' : 'none';
    if (this.eyesSleepy) this.eyesSleepy.style.display = isSleepy ? 'block' : 'none';
    if (this.eyesPanic) this.eyesPanic.style.display = isPanic ? 'block' : 'none';
    if (this.eyesBlink) this.eyesBlink.style.display = 'none';
    if (this.zzzGroup) this.zzzGroup.style.display = isSleepy ? 'block' : 'none';

    this.mouthNormal.style.display = !isHappy && !isSurprised && !isPanic ? 'block' : 'none';
    this.mouthHappy.style.display = this.mood === 'happy' ? 'block' : 'none';
    this.mouthSurprised.style.display = isSurprised || isPanic ? 'block' : 'none';
    if (this.mouthEating) this.mouthEating.style.display = isEating ? 'block' : 'none';
  }

  private applyPropVisuals(): void {
    const showHeadphones = this.accessory === 'headphones' || this.musicMode;
    const showSunglasses =
      this.accessory === 'sunglasses' || (this.accessory === 'none' && this.autoSunglasses);

    if (this.accHeadphones) this.accHeadphones.style.display = showHeadphones ? 'block' : 'none';
    if (this.accCrown) this.accCrown.style.display = this.accessory === 'crown' ? 'block' : 'none';
    if (this.accBow) this.accBow.style.display = this.accessory === 'bow' ? 'block' : 'none';
    if (this.accSunglasses) this.accSunglasses.style.display = showSunglasses ? 'block' : 'none';

    if (this.waterCupProp) this.waterCupProp.style.display = this.waterCupVisible ? 'block' : 'none';
    if (this.nightLampProp) this.nightLampProp.style.display = this.nightLampVisible ? 'block' : 'none';
    if (this.musicNotesGroup) this.musicNotesGroup.style.display = this.musicMode ? 'block' : 'none';

    const showSweat = this.heatLevel >= 1 || this.systemAlert === 'hot';
    if (this.sweatGroup) this.sweatGroup.style.display = showSweat ? 'block' : 'none';
    if (this.heatFlameGroup) this.heatFlameGroup.style.display = this.heatLevel === 2 ? 'block' : 'none';
    if (this.batteryBadge) {
      this.batteryBadge.style.display = this.systemAlert === 'low-battery' ? 'block' : 'none';
    }
    if (this.kbFrame) {
      const t = PET_THEMES[this.themeIndex];
      this.kbFrame.setAttribute('fill', this.systemAlert === 'hot' ? '#FFCDD2' : t.kbBody);
    }
  }

  private scheduleBlink(): void {
    const nextDelay = 2600 + Math.random() * 3400;
    this.blinkTimer = window.setTimeout(() => {
      if (this.mood === 'idle' && this.eyesNormal && this.eyesBlink) {
        this.eyesNormal.style.display = 'none';
        this.eyesBlink.style.display = 'block';
        window.setTimeout(() => {
          if (this.mood === 'idle' && this.eyesNormal && this.eyesBlink) {
            this.eyesBlink.style.display = 'none';
            this.eyesNormal.style.display = 'block';
          }
        }, 140);
      }
      this.scheduleBlink();
    }, nextDelay);
  }

  private startLoop(): void {
    const tick = () => {
      this.currentLookX += (this.targetLookX - this.currentLookX) * 0.14;
      this.currentLookY += (this.targetLookY - this.currentLookY) * 0.14;

      if (this.faceGroup) {
        const fx = this.currentLookX * 6.5;
        const fy = this.currentLookY * 4.5;
        this.faceGroup.setAttribute('transform', `translate(${fx.toFixed(2)}, ${fy.toFixed(2)})`);
      }

      if (this.pupilLeft && this.pupilRight) {
        const px = this.currentLookX * 2.4;
        const py = this.currentLookY * 2.0;
        this.pupilLeft.setAttribute('cx', (86 + px).toFixed(2));
        this.pupilLeft.setAttribute('cy', (94 + py).toFixed(2));
        this.pupilRight.setAttribute('cx', (134 + px).toFixed(2));
        this.pupilRight.setAttribute('cy', (94 + py).toFixed(2));
      }

      if (this.mouseGroup) {
        const mx = this.currentLookX * 4.2;
        const my = this.currentLookY * 2.4;
        this.mouseGroup.setAttribute('transform', `translate(${mx.toFixed(2)}, ${my.toFixed(2)})`);
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
