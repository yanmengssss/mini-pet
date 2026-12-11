/**
 * 轻量 Live2D 接入适配层：
 * 默认不打入任何重型依赖，保持极简体积；
 * 当用户填入 model3.json 地址并点击加载时，再按需加载 Cubism Core + PixiJS + pixi-live2d-display。
 */

interface Live2DModelLike {
  scale: { set: (v: number) => void };
  anchor: { set: (x: number, y: number) => void };
  x: number;
  y: number;
  width: number;
  height: number;
  focus: (x: number, y: number) => void;
  motion?: (group: string) => void;
}

declare global {
  interface Window {
    PIXI?: {
      Application: new (opts: Record<string, unknown>) => {
        stage: { addChild: (child: unknown) => void; removeChildren: () => void };
        renderer?: {
          plugins?: {
            interaction?: {
              autoPreventDefault?: boolean;
            };
          };
        };
        destroy: (removeView?: boolean) => void;
      };
      live2d?: {
        Live2DModel: {
          from: (url: string, options?: Record<string, unknown>) => Promise<Live2DModelLike>;
        };
      };
    };
    Live2DCubismCore?: unknown;
  }
}

const SCRIPT_URLS = [
  'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js',
  'https://cdn.jsdelivr.net/npm/pixi.js@6.5.10/dist/browser/pixi.min.js',
  'https://cdn.jsdelivr.net/npm/pixi-live2d-display@0.4.0/dist/cubism4.min.js',
];

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`加载脚本失败: ${src}`));
    document.head.appendChild(script);
  });
}

export class Live2DAdapter {
  private canvas: HTMLCanvasElement;
  private app: {
    stage: { addChild: (child: unknown) => void; removeChildren: () => void };
    renderer?: {
      plugins?: {
        interaction?: {
          autoPreventDefault?: boolean;
        };
      };
    };
    destroy: (removeView?: boolean) => void;
  } | null = null;
  private model: Live2DModelLike | null = null;
  private active = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  public isActive(): boolean {
    return this.active;
  }

  public async load(modelUrl: string): Promise<void> {
    for (const url of SCRIPT_URLS) {
      await loadScript(url);
    }

    if (!window.PIXI?.live2d?.Live2DModel) {
      throw new Error('Live2D 运行时初始化失败，请检查网络连接或本地依赖。');
    }

    if (!this.app) {
      this.app = new window.PIXI.Application({
        view: this.canvas,
        transparent: true,
        autoStart: true,
        width: 210,
        height: 210,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });
      if (this.app.renderer?.plugins?.interaction) {
        this.app.renderer.plugins.interaction.autoPreventDefault = false;
      }
    } else {
      this.app.stage.removeChildren();
    }

    const model = await window.PIXI.live2d.Live2DModel.from(modelUrl, {
      autoInteract: false,
    });
    const scale = Math.min(200 / model.width, 200 / model.height);
    model.scale.set(scale);
    model.anchor.set(0.5, 0.5);
    model.x = 105;
    model.y = 112;

    this.app.stage.addChild(model);
    this.model = model;
    this.active = true;
  }

  public focus(x: number, y: number): void {
    if (this.active && this.model) {
      this.model.focus(x, y);
    }
  }

  public tap(): void {
    if (this.active && this.model?.motion) {
      this.model.motion('TapBody');
    }
  }

  public unload(): void {
    this.active = false;
    this.model = null;
    if (this.app) {
      this.app.stage.removeChildren();
    }
  }
}
