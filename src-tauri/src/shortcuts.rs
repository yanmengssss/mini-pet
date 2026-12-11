use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct HotkeyBinding {
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
    pub vk: u16,
    pub label: String,
}

impl HotkeyBinding {
    pub fn matches(&self, ctrl: bool, shift: bool, alt: bool, vk: usize) -> bool {
        self.vk != 0 && self.ctrl == ctrl && self.shift == shift && self.alt == alt && self.vk as usize == vk
    }

    pub fn format_label(&self) -> String {
        let mut parts: Vec<&str> = Vec::new();
        if self.ctrl {
            parts.push("Ctrl");
        }
        if self.shift {
            parts.push("Shift");
        }
        if self.alt {
            parts.push("Alt");
        }
        let key_name = vk_to_key_name(self.vk);
        if parts.is_empty() {
            key_name
        } else {
            format!("{}+{}", parts.join("+"), key_name)
        }
    }

    pub fn normalized(mut self) -> Self {
        self.label = self.format_label();
        self
    }

    pub fn is_valid(&self) -> bool {
        (self.ctrl || self.shift || self.alt) && is_supported_vk(self.vk)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutConfig {
    pub toggle_visible: HotkeyBinding,
    pub toggle_notes: HotkeyBinding,
    pub toggle_translate: HotkeyBinding,
    pub screen_ocr: HotkeyBinding,
}

impl Default for ShortcutConfig {
    fn default() -> Self {
        Self {
            toggle_visible: HotkeyBinding {
                ctrl: false,
                shift: false,
                alt: true,
                vk: 0x50, // P
                label: "Alt+P".to_string(),
            },
            toggle_notes: HotkeyBinding {
                ctrl: true,
                shift: true,
                alt: false,
                vk: 0x4E, // N
                label: "Ctrl+Shift+N".to_string(),
            },
            toggle_translate: HotkeyBinding {
                ctrl: true,
                shift: true,
                alt: false,
                vk: 0x54, // T
                label: "Ctrl+Shift+T".to_string(),
            },
            screen_ocr: HotkeyBinding {
                ctrl: true,
                shift: true,
                alt: false,
                vk: 0x51, // Q
                label: "Ctrl+Shift+Q".to_string(),
            },
        }
    }
}

impl ShortcutConfig {
    pub fn normalized(self) -> Self {
        Self {
            toggle_visible: self.toggle_visible.normalized(),
            toggle_notes: self.toggle_notes.normalized(),
            toggle_translate: self.toggle_translate.normalized(),
            screen_ocr: self.screen_ocr.normalized(),
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        let items = [
            ("显示 / 隐藏宠物", &self.toggle_visible),
            ("打开 / 隐藏备忘录", &self.toggle_notes),
            ("打开 / 隐藏翻译", &self.toggle_translate),
            ("截图提取 & 翻译", &self.screen_ocr),
        ];

        for (name, binding) in &items {
            if !binding.is_valid() {
                return Err(format!("「{name}」快捷键必须包含 Ctrl/Shift/Alt 修饰键和有效按键"));
            }
        }

        for i in 0..items.len() {
            for j in (i + 1)..items.len() {
                if items[i].1.ctrl == items[j].1.ctrl
                    && items[i].1.shift == items[j].1.shift
                    && items[i].1.alt == items[j].1.alt
                    && items[i].1.vk == items[j].1.vk
                {
                    return Err(format!(
                        "「{}」与「{}」的快捷键冲突（{}）",
                        items[i].0,
                        items[j].0,
                        items[i].1.format_label()
                    ));
                }
            }
        }
        Ok(())
    }
}

fn is_supported_vk(vk: u16) -> bool {
    matches!(vk, 0x30..=0x39 | 0x41..=0x5A | 0x70..=0x7B)
}

fn vk_to_key_name(vk: u16) -> String {
    match vk {
        0x30..=0x39 => ((vk as u8) as char).to_string(),
        0x41..=0x5A => ((vk as u8) as char).to_string(),
        0x70..=0x7B => format!("F{}", vk - 0x6F),
        _ => format!("Key({vk:#X})"),
    }
}

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("shortcuts.json"))
}

pub fn load_config(app: &AppHandle) -> ShortcutConfig {
    let Some(path) = config_path(app) else {
        return ShortcutConfig::default();
    };
    let Ok(content) = fs::read_to_string(path) else {
        return ShortcutConfig::default();
    };
    match serde_json::from_str::<ShortcutConfig>(&content) {
        Ok(cfg) => {
            let normalized = cfg.normalized();
            if normalized.validate().is_ok() {
                normalized
            } else {
                ShortcutConfig::default()
            }
        }
        Err(_) => ShortcutConfig::default(),
    }
}

pub fn save_config(app: &AppHandle, config: &ShortcutConfig) -> Result<(), String> {
    let Some(path) = config_path(app) else {
        return Err("无法定位应用配置目录".to_string());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(config).map_err(|e| format!("序列化失败: {e}"))?;
    fs::write(path, json).map_err(|e| format!("保存快捷键配置失败: {e}"))?;
    Ok(())
}
