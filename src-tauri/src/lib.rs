mod ocr;
mod shortcuts;
mod translate;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Serialize;
use std::ffi::c_void;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Mutex,
};
use std::time::Duration;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct FileTime {
    low_date_time: u32,
    high_date_time: u32,
}

#[cfg(target_os = "windows")]
impl FileTime {
    fn to_u64(self) -> u64 {
        ((self.high_date_time as u64) << 32) | (self.low_date_time as u64)
    }
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct MemoryStatusEx {
    length: u32,
    memory_load: u32,
    total_phys: u64,
    avail_phys: u64,
    total_page_file: u64,
    avail_page_file: u64,
    total_virtual: u64,
    avail_virtual: u64,
    avail_extended_virtual: u64,
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Default)]
struct SystemPowerStatus {
    ac_line_status: u8,
    battery_flag: u8,
    battery_life_percent: u8,
    system_status_flag: u8,
    battery_life_time: u32,
    battery_full_life_time: u32,
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn GetAsyncKeyState(v_key: i32) -> i16;
    fn GetForegroundWindow() -> isize;
    fn GetWindowTextW(hwnd: isize, lp_string: *mut u16, n_max_count: i32) -> i32;
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Clone, Copy)]
struct Guid {
    data1: u32,
    data2: u16,
    data3: u16,
    data4: [u8; 8],
}

#[cfg(target_os = "windows")]
#[link(name = "ole32")]
extern "system" {
    fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
    fn CoCreateInstance(
        rclsid: *const Guid,
        p_unk_outer: *mut c_void,
        dw_cls_context: u32,
        riid: *const Guid,
        ppv: *mut *mut c_void,
    ) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn GetSystemTimes(
        idle_time: *mut FileTime,
        kernel_time: *mut FileTime,
        user_time: *mut FileTime,
    ) -> i32;
    fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
    fn GetSystemPowerStatus(lp_system_power_status: *mut SystemPowerStatus) -> i32;
}

#[derive(Clone, Serialize)]
struct InputActivityPayload {
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    hotkey: Option<&'static str>,
}

#[derive(Clone, Serialize)]
struct SystemStatus {
    cpu_percent: u8,
    memory_percent: u8,
    battery_percent: Option<u8>,
    is_charging: bool,
    window_title: String,
    scene: &'static str,
    music_detected: bool,
    audio_peak: f32,
}

#[derive(Default)]
struct CpuSample {
    idle: u64,
    kernel: u64,
    user: u64,
    initialized: bool,
}

struct TrayShortcutItems {
    show_hide: MenuItem<tauri::Wry>,
    open_notepad: MenuItem<tauri::Wry>,
    open_translate: MenuItem<tauri::Wry>,
    screen_ocr: MenuItem<tauri::Wry>,
}

struct AppState {
    manual_click_through: AtomicBool,
    cpu_sample: Mutex<CpuSample>,
    audio_peak_bits: AtomicU32,
    captured_screen: Mutex<Option<ocr::CapturedScreen>>,
    pending_ocr_text: Mutex<Option<String>>,
    shortcuts: Mutex<shortcuts::ShortcutConfig>,
    recording_shortcut: AtomicBool,
    tray_items: Mutex<Option<TrayShortcutItems>>,
}

#[derive(Serialize)]
struct CursorInfo {
    x: f64,
    y: f64,
    win_x: f64,
    win_y: f64,
    win_w: f64,
    win_h: f64,
}

#[cfg(target_os = "windows")]
fn read_window_title(hwnd: isize) -> String {
    if hwnd == 0 {
        return String::new();
    }
    let mut buf = [0u16; 256];
    let len = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

#[cfg(target_os = "windows")]
fn classify_scene(title: &str) -> &'static str {
    let lower = title.to_lowercase();
    if lower.is_empty() || lower.contains("minipet") {
        return "idle";
    }
    if [
        "visual studio",
        "vs code",
        "vscode",
        "cursor",
        "windsurf",
        "antigravity",
        "intellij",
        "pycharm",
        "webstorm",
        "goland",
        "clion",
        "rustrover",
        "android studio",
        "sublime",
        "neovim",
        "powershell",
        "windows terminal",
        "cmd.exe",
        "git bash",
        "github",
        "gitlab",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return "coding";
    }
    if [
        "spotify",
        "网易云音乐",
        "qq音乐",
        "酷狗",
        "酷我",
        "apple music",
        "youtube music",
        "foobar2000",
        "musicbee",
        "汽水音乐",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return "music";
    }
    if [
        "bilibili",
        "哔哩哔哩",
        "youtube",
        "netflix",
        "爱奇艺",
        "腾讯视频",
        "优酷",
        "抖音",
        "douyin",
        "twitch",
        "steam",
        "原神",
        "星穹铁道",
        "英雄联盟",
        "valorant",
        "minecraft",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return "media";
    }
    if [
        "微信",
        "wechat",
        "qq",
        "钉钉",
        "飞书",
        "lark",
        "slack",
        "discord",
        "telegram",
        "teams",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
    {
        return "chat";
    }
    "idle"
}

#[cfg(target_os = "windows")]
fn sample_cpu_percent(state: &AppState) -> u8 {
    let mut idle = FileTime::default();
    let mut kernel = FileTime::default();
    let mut user = FileTime::default();
    let ok = unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) };
    if ok == 0 {
        return 0;
    }
    let idle_v = idle.to_u64();
    let kernel_v = kernel.to_u64();
    let user_v = user.to_u64();

    let Ok(mut prev) = state.cpu_sample.lock() else {
        return 0;
    };
    if !prev.initialized {
        prev.idle = idle_v;
        prev.kernel = kernel_v;
        prev.user = user_v;
        prev.initialized = true;
        return 0;
    }

    let d_idle = idle_v.saturating_sub(prev.idle);
    let d_kernel = kernel_v.saturating_sub(prev.kernel);
    let d_user = user_v.saturating_sub(prev.user);
    prev.idle = idle_v;
    prev.kernel = kernel_v;
    prev.user = user_v;

    let total = d_kernel.saturating_add(d_user);
    if total == 0 {
        return 0;
    }
    let busy = total.saturating_sub(d_idle);
    ((busy.saturating_mul(100)) / total).min(100) as u8
}

#[cfg(target_os = "windows")]
fn sample_memory_percent() -> u8 {
    let mut mem = MemoryStatusEx {
        length: std::mem::size_of::<MemoryStatusEx>() as u32,
        memory_load: 0,
        total_phys: 0,
        avail_phys: 0,
        total_page_file: 0,
        avail_page_file: 0,
        total_virtual: 0,
        avail_virtual: 0,
        avail_extended_virtual: 0,
    };
    let ok = unsafe { GlobalMemoryStatusEx(&mut mem) };
    if ok == 0 {
        return 0;
    }
    mem.memory_load.min(100) as u8
}

#[cfg(target_os = "windows")]
fn sample_battery() -> (Option<u8>, bool) {
    let mut power = SystemPowerStatus::default();
    let ok = unsafe { GetSystemPowerStatus(&mut power) };
    if ok == 0 {
        return (None, false);
    }
    // battery_flag & 128 == No system battery (desktop PC); 255 == unknown
    if (power.battery_flag & 128) != 0 || power.battery_life_percent == 255 {
        return (None, power.ac_line_status == 1);
    }
    (
        Some(power.battery_life_percent.min(100)),
        power.ac_line_status == 1,
    )
}

#[cfg(target_os = "windows")]
fn start_input_monitor(app: AppHandle) {
    std::thread::spawn(move || {
        let mut prev_down = [false; 256];
        loop {
            std::thread::sleep(Duration::from_millis(26));

            let mut key_pressed = false;
            let mut click_pressed = false;
            let mut hotkey: Option<&'static str> = None;

            let ctrl_down = unsafe { GetAsyncKeyState(0x11) } < 0
                || unsafe { GetAsyncKeyState(0xA2) } < 0
                || unsafe { GetAsyncKeyState(0xA3) } < 0; // VK_CONTROL / LCONTROL / RCONTROL
            let shift_down = unsafe { GetAsyncKeyState(0x10) } < 0
                || unsafe { GetAsyncKeyState(0xA0) } < 0
                || unsafe { GetAsyncKeyState(0xA1) } < 0; // VK_SHIFT / LSHIFT / RSHIFT
            let alt_down = unsafe { GetAsyncKeyState(0x12) } < 0
                || unsafe { GetAsyncKeyState(0xA4) } < 0
                || unsafe { GetAsyncKeyState(0xA5) } < 0; // VK_MENU / LMENU / RMENU

            // Mouse buttons: VK_LBUTTON (0x01), VK_RBUTTON (0x02)
            for vk in [0x01usize, 0x02usize] {
                let is_down = unsafe { GetAsyncKeyState(vk as i32) } < 0;
                if is_down && !prev_down[vk] {
                    click_pressed = true;
                }
                prev_down[vk] = is_down;
            }

            // Keyboard keys: 0x08 (Backspace) ..= 0xDE (OEM quotes)
            for vk in 0x08usize..=0xDEusize {
                // Skip modifier-only triggers from counting as typing
                if matches!(vk, 0x10..=0x12 | 0xA0..=0xA5) {
                    continue;
                }
                let is_down = unsafe { GetAsyncKeyState(vk as i32) } < 0;
                if is_down && !prev_down[vk] {
                    let state = app.state::<AppState>();
                    if !state.recording_shortcut.load(Ordering::Relaxed) {
                        let cfg = state
                            .shortcuts
                            .lock()
                            .map(|g| g.clone())
                            .unwrap_or_default();

                        if cfg.toggle_visible.matches(ctrl_down, shift_down, alt_down, vk) {
                            if let Some(window) = app.get_webview_window("main") {
                                let visible = window.is_visible().unwrap_or(true);
                                if visible {
                                    let _ = window.hide();
                                } else {
                                    let _ = window.show();
                                    let _ = window.set_focus();
                                }
                            }
                            prev_down[vk] = is_down;
                            continue;
                        }

                        if cfg.toggle_notes.matches(ctrl_down, shift_down, alt_down, vk) {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                toggle_notes_window(&app_handle);
                            });
                            prev_down[vk] = is_down;
                            continue;
                        }

                        if cfg.toggle_translate.matches(ctrl_down, shift_down, alt_down, vk) {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                toggle_translate_window(&app_handle);
                            });
                            prev_down[vk] = is_down;
                            continue;
                        }

                        if cfg.screen_ocr.matches(ctrl_down, shift_down, alt_down, vk) {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = start_capture_overlay(&app_handle, false).await;
                            });
                            prev_down[vk] = is_down;
                            continue;
                        }
                    }

                    key_pressed = true;
                    if ctrl_down && vk == 0x43 {
                        hotkey = Some("copy");
                    } else if ctrl_down && vk == 0x56 {
                        hotkey = Some("paste");
                    } else if vk == 0x08 {
                        hotkey = Some("backspace");
                    }
                }
                prev_down[vk] = is_down;
            }

            if key_pressed {
                let _ = app.emit(
                    "pet://input-activity",
                    InputActivityPayload {
                        kind: "key",
                        hotkey,
                    },
                );
            } else if click_pressed {
                let _ = app.emit(
                    "pet://input-activity",
                    InputActivityPayload {
                        kind: "click",
                        hotkey: None,
                    },
                );
            }
        }
    });
}

#[cfg(target_os = "windows")]
unsafe fn com_release(obj: *mut c_void) {
    if obj.is_null() {
        return;
    }
    let vtable = *(obj as *const *const *const c_void);
    let release: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vtable.add(2));
    release(obj);
}

#[cfg(target_os = "windows")]
unsafe fn acquire_audio_meter() -> Option<*mut c_void> {
    const CLSID_MM_DEVICE_ENUMERATOR: Guid = Guid {
        data1: 0xBCDE0395,
        data2: 0xE52F,
        data3: 0x467C,
        data4: [0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E],
    };
    const IID_IMM_DEVICE_ENUMERATOR: Guid = Guid {
        data1: 0xA95664D2,
        data2: 0x9614,
        data3: 0x4F35,
        data4: [0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6],
    };
    const IID_IAUDIO_METER_INFORMATION: Guid = Guid {
        data1: 0xC02216F6,
        data2: 0x8C67,
        data3: 0x4B5B,
        data4: [0x9D, 0x00, 0xD0, 0x08, 0xE7, 0x3E, 0x00, 0x64],
    };
    const CLSCTX_ALL: u32 = 0x17;

    let mut enumerator: *mut c_void = std::ptr::null_mut();
    let hr = CoCreateInstance(
        &CLSID_MM_DEVICE_ENUMERATOR,
        std::ptr::null_mut(),
        CLSCTX_ALL,
        &IID_IMM_DEVICE_ENUMERATOR,
        &mut enumerator,
    );
    if hr < 0 || enumerator.is_null() {
        return None;
    }

    // IMMDeviceEnumerator::GetDefaultAudioEndpoint (vtable slot 4): eRender=0, eConsole=0
    let enum_vt = *(enumerator as *const *const *const c_void);
    let get_default_endpoint: unsafe extern "system" fn(
        *mut c_void,
        u32,
        u32,
        *mut *mut c_void,
    ) -> i32 = std::mem::transmute(*enum_vt.add(4));

    let mut device: *mut c_void = std::ptr::null_mut();
    let hr = get_default_endpoint(enumerator, 0, 0, &mut device);
    com_release(enumerator);
    if hr < 0 || device.is_null() {
        return None;
    }

    // IMMDevice::Activate (vtable slot 3)
    let dev_vt = *(device as *const *const *const c_void);
    let activate: unsafe extern "system" fn(
        *mut c_void,
        *const Guid,
        u32,
        *mut c_void,
        *mut *mut c_void,
    ) -> i32 = std::mem::transmute(*dev_vt.add(3));

    let mut meter: *mut c_void = std::ptr::null_mut();
    let hr = activate(
        device,
        &IID_IAUDIO_METER_INFORMATION,
        CLSCTX_ALL,
        std::ptr::null_mut(),
        &mut meter,
    );
    com_release(device);
    if hr < 0 || meter.is_null() {
        return None;
    }
    Some(meter)
}

#[cfg(target_os = "windows")]
fn start_audio_monitor(app: AppHandle) {
    std::thread::spawn(move || unsafe {
        // COINIT_MULTITHREADED = 0x0
        let _ = CoInitializeEx(std::ptr::null_mut(), 0x0);
        let mut meter: Option<*mut c_void> = None;
        let mut refresh_ticks: u32 = 0;

        loop {
            if meter.is_none() || refresh_ticks >= 50 {
                if let Some(old) = meter.take() {
                    com_release(old);
                }
                meter = acquire_audio_meter();
                refresh_ticks = 0;
            }
            refresh_ticks += 1;

            let mut peak: f32 = 0.0;
            if let Some(m) = meter {
                let vt = *(m as *const *const *const c_void);
                let get_peak: unsafe extern "system" fn(*mut c_void, *mut f32) -> i32 =
                    std::mem::transmute(*vt.add(3));
                let hr = get_peak(m, &mut peak);
                if hr < 0 {
                    com_release(m);
                    meter = None;
                    peak = 0.0;
                }
            }

            let state = app.state::<AppState>();
            state
                .audio_peak_bits
                .store(peak.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);

            std::thread::sleep(Duration::from_millis(120));
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn start_audio_monitor(_app: AppHandle) {}

#[cfg(not(target_os = "windows"))]
fn start_input_monitor(_app: AppHandle) {}

#[tauri::command]
fn get_cursor_info(window: WebviewWindow) -> Result<CursorInfo, String> {
    let cursor = window.cursor_position().map_err(|e| e.to_string())?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let scale = window.scale_factor().unwrap_or(1.0);

    Ok(CursorInfo {
        x: cursor.x / scale,
        y: cursor.y / scale,
        win_x: pos.x as f64 / scale,
        win_y: pos.y as f64 / scale,
        win_w: size.width as f64 / scale,
        win_h: size.height as f64 / scale,
    })
}

#[tauri::command]
fn set_click_through(
    window: WebviewWindow,
    state: tauri::State<'_, AppState>,
    ignore: bool,
) -> Result<(), String> {
    if state.manual_click_through.load(Ordering::Relaxed) {
        return Ok(());
    }
    window
        .set_ignore_cursor_events(ignore)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_window_position(window: WebviewWindow, x: i32, y: i32) -> Result<(), String> {
    // 校验坐标在可用屏幕附近，避免恢复到屏外丢失
    if let Ok(monitors) = window.available_monitors() {
        let win_size = window.outer_size().map_err(|e| e.to_string())?;
        let inside_any = monitors.iter().any(|m| {
            let mp = m.position();
            let ms = m.size();
            let min_x = mp.x - (win_size.width as i32 / 2);
            let max_x = mp.x + ms.width as i32 - (win_size.width as i32 / 2);
            let min_y = mp.y - (win_size.height as i32 / 2);
            let max_y = mp.y + ms.height as i32 - (win_size.height as i32 / 2);
            x >= min_x && x <= max_x && y >= min_y && y <= max_y
        });
        if !inside_any {
            return Ok(());
        }
    }
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_window_position(window: WebviewWindow) -> Result<(i32, i32), String> {
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    Ok((pos.x, pos.y))
}

#[derive(Clone, Serialize)]
struct NotesFocusPayload {
    #[serde(rename = "focusPinned")]
    focus_pinned: bool,
}

fn bring_window_to_front(win: &WebviewWindow) {
    let _ = win.unminimize();
    let _ = win.show();
    // Windows 下防止被前台应用压住：短暂置顶再取消，确保弹到最前面
    let _ = win.set_always_on_top(true);
    let _ = win.set_focus();
    let _ = win.set_always_on_top(false);
}

fn open_or_focus_notes_window(app: &AppHandle, focus_pinned: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("notes") {
        bring_window_to_front(&win);
        let _ = win.emit(
            "pet://notes-focus",
            NotesFocusPayload { focus_pinned },
        );
        return Ok(());
    }

    let url = if focus_pinned {
        "notes.html?pinned=1"
    } else {
        "notes.html"
    };

    let win = WebviewWindowBuilder::new(app, "notes", WebviewUrl::App(url.into()))
        .title("MiniPet 备忘录")
        .inner_size(760.0, 500.0)
        .min_inner_size(520.0, 360.0)
        .resizable(true)
        .center()
        .build()
        .map_err(|e| e.to_string())?;

    bring_window_to_front(&win);
    Ok(())
}

fn toggle_notes_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("notes") {
        let visible = win.is_visible().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = win.hide();
            return;
        }
    }
    let _ = open_or_focus_notes_window(app, false);
}

#[derive(Clone, Serialize)]
struct OcrResultPayload {
    text: String,
    #[serde(rename = "autoTranslate")]
    auto_translate: bool,
}

fn open_or_focus_translate_window(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("translate") {
        bring_window_to_front(&win);
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(app, "translate", WebviewUrl::App("translate.html".into()))
        .title("MiniPet 翻译 & 文字提取")
        .inner_size(680.0, 480.0)
        .min_inner_size(460.0, 360.0)
        .resizable(true)
        .center()
        .build()
        .map_err(|e| e.to_string())?;

    bring_window_to_front(&win);
    Ok(())
}

fn toggle_translate_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("translate") {
        let visible = win.is_visible().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = win.hide();
            return;
        }
    }
    let _ = open_or_focus_translate_window(app);
}

async fn start_capture_overlay(app: &AppHandle, hide_translate: bool) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("capture") {
        let _ = existing.close();
    }

    if hide_translate {
        if let Some(t_win) = app.get_webview_window("translate") {
            let _ = t_win.hide();
        }
        let _ = tauri::async_runtime::spawn_blocking(|| {
            std::thread::sleep(Duration::from_millis(160));
        })
        .await;
    }

    let captured = tauri::async_runtime::spawn_blocking(ocr::capture_cursor_monitor)
        .await
        .map_err(|e| format!("截屏任务异常: {e}"))??;

    let (x, y, width, height) = (captured.x, captured.y, captured.width, captured.height);
    {
        let state = app.state::<AppState>();
        if let Ok(mut guard) = state.captured_screen.lock() {
            *guard = Some(captured);
        };
    }

    let win = WebviewWindowBuilder::new(app, "capture", WebviewUrl::App("capture.html".into()))
        .title("MiniPet 区域截图")
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    let _ = win.set_position(PhysicalPosition::new(x, y));
    let _ = win.set_size(PhysicalSize::new(width, height));
    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
async fn open_translate_window(app: AppHandle) -> Result<(), String> {
    open_or_focus_translate_window(&app)
}

#[tauri::command]
async fn start_screen_capture(
    app: AppHandle,
    hide_translate: Option<bool>,
) -> Result<(), String> {
    start_capture_overlay(&app, hide_translate.unwrap_or(false)).await
}

#[tauri::command]
fn get_capture_image(state: tauri::State<'_, AppState>) -> Result<ocr::CaptureInfoPayload, String> {
    let guard = state
        .captured_screen
        .lock()
        .map_err(|_| "读取截屏缓存失败".to_string())?;
    let screen = guard
        .as_ref()
        .ok_or_else(|| "当前没有可用的截屏缓存".to_string())?;
    Ok(ocr::CaptureInfoPayload {
        x: screen.x,
        y: screen.y,
        width: screen.width,
        height: screen.height,
        image_data_url: screen.png_data_url.clone(),
    })
}

#[tauri::command]
async fn cancel_screen_capture(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    if let Ok(mut guard) = state.captured_screen.lock() {
        *guard = None;
    }
    if let Some(win) = app.get_webview_window("capture") {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
async fn finish_screen_capture(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    rx: f64,
    ry: f64,
    rw: f64,
    rh: f64,
    lang_tag: Option<String>,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("capture") {
        let _ = win.close();
    }

    let screen = {
        let mut guard = state
            .captured_screen
            .lock()
            .map_err(|_| "读取截屏缓存失败".to_string())?;
        guard
            .take()
            .ok_or_else(|| "截屏缓存已失效，请重新截图".to_string())?
    };

    let text = tauri::async_runtime::spawn_blocking(move || {
        let png = ocr::crop_captured_to_png(&screen, rx, ry, rw, rh)?;
        ocr::recognize_image_bytes(&png, lang_tag.as_deref())
    })
    .await
    .map_err(|e| format!("OCR 任务异常: {e}"))??;

    let existed = app.get_webview_window("translate").is_some();
    if !existed {
        if let Ok(mut pending) = state.pending_ocr_text.lock() {
            *pending = Some(text.clone());
        }
    }

    open_or_focus_translate_window(&app)?;

    if existed {
        if let Some(t_win) = app.get_webview_window("translate") {
            let _ = t_win.emit(
                "pet://ocr-result",
                OcrResultPayload {
                    text,
                    auto_translate: true,
                },
            );
        }
    }
    Ok(())
}

#[tauri::command]
fn take_pending_ocr_text(state: tauri::State<'_, AppState>) -> Option<String> {
    state.pending_ocr_text.lock().ok().and_then(|mut g| g.take())
}

#[tauri::command]
async fn ocr_image_base64(
    image_base64: String,
    lang_tag: Option<String>,
) -> Result<String, String> {
    let payload = image_base64
        .split_once(',')
        .map(|(_, b64)| b64)
        .unwrap_or(&image_base64);
    let bytes = BASE64
        .decode(payload.trim())
        .map_err(|e| format!("图片 Base64 解码失败: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        ocr::recognize_image_bytes(&bytes, lang_tag.as_deref())
    })
    .await
    .map_err(|e| format!("OCR 任务异常: {e}"))?
}

#[tauri::command]
fn get_ocr_languages() -> Vec<ocr::OcrLanguage> {
    ocr::list_ocr_languages()
}

#[tauri::command]
async fn translate_text(
    text: String,
    from: String,
    to: String,
    engine: String,
) -> Result<translate::TranslateResult, String> {
    translate::translate_text(&text, &from, &to, &engine).await
}

fn open_or_focus_shortcuts_window(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("shortcuts") {
        bring_window_to_front(&win);
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(app, "shortcuts", WebviewUrl::App("shortcuts.html".into()))
        .title("MiniPet 快捷键设置")
        .inner_size(460.0, 380.0)
        .min_inner_size(420.0, 340.0)
        .resizable(false)
        .center()
        .build()
        .map_err(|e| e.to_string())?;

    bring_window_to_front(&win);
    Ok(())
}

fn update_tray_shortcut_labels(state: &AppState, cfg: &shortcuts::ShortcutConfig) {
    if let Ok(guard) = state.tray_items.lock() {
        if let Some(items) = guard.as_ref() {
            let _ = items
                .show_hide
                .set_text(format!("显示 / 隐藏宠物 ({})", cfg.toggle_visible.label));
            let _ = items
                .open_notepad
                .set_text(format!("打开备忘录 ({})", cfg.toggle_notes.label));
            let _ = items
                .open_translate
                .set_text(format!("打开翻译 / OCR ({})", cfg.toggle_translate.label));
            let _ = items
                .screen_ocr
                .set_text(format!("截图提取 & 翻译 ({})", cfg.screen_ocr.label));
        }
    }
}

#[tauri::command]
async fn open_shortcuts_window(app: AppHandle) -> Result<(), String> {
    open_or_focus_shortcuts_window(&app)
}

#[tauri::command]
fn get_shortcut_config(state: tauri::State<'_, AppState>) -> shortcuts::ShortcutConfig {
    state
        .shortcuts
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn set_shortcut_recording(state: tauri::State<'_, AppState>, recording: bool) {
    state.recording_shortcut.store(recording, Ordering::Relaxed);
}

#[tauri::command]
fn save_shortcut_config(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    config: shortcuts::ShortcutConfig,
) -> Result<shortcuts::ShortcutConfig, String> {
    let normalized = config.normalized();
    normalized.validate()?;
    shortcuts::save_config(&app, &normalized)?;
    if let Ok(mut guard) = state.shortcuts.lock() {
        *guard = normalized.clone();
    }
    update_tray_shortcut_labels(&state, &normalized);
    let _ = app.emit("pet://shortcuts-updated", &normalized);
    Ok(normalized)
}

#[tauri::command]
fn reset_shortcut_config(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<shortcuts::ShortcutConfig, String> {
    let defaults = shortcuts::ShortcutConfig::default();
    shortcuts::save_config(&app, &defaults)?;
    if let Ok(mut guard) = state.shortcuts.lock() {
        *guard = defaults.clone();
    }
    update_tray_shortcut_labels(&state, &defaults);
    let _ = app.emit("pet://shortcuts-updated", &defaults);
    Ok(defaults)
}

// 拖拽小猫前先确保取消穿透并激活窗口焦点（避免打开备忘录等子窗后失焦导致拖拽失效）
#[tauri::command]
fn start_drag_main_window(window: WebviewWindow) -> Result<(), String> {
    let _ = window.set_ignore_cursor_events(false);
    let _ = window.set_focus();
    window.start_dragging().map_err(|e| e.to_string())
}

// 注意：Windows WebView2 下必须用 async command 创建新窗口，同步 command 会导致主线程死锁白屏
#[tauri::command]
async fn open_notes_window(app: AppHandle, focus_pinned: Option<bool>) -> Result<(), String> {
    open_or_focus_notes_window(&app, focus_pinned.unwrap_or(false))
}

#[tauri::command]
fn get_audio_peak(state: tauri::State<'_, AppState>) -> f32 {
    f32::from_bits(state.audio_peak_bits.load(Ordering::Relaxed))
}

#[tauri::command]
fn get_system_status(state: tauri::State<'_, AppState>) -> SystemStatus {
    let audio_peak = f32::from_bits(state.audio_peak_bits.load(Ordering::Relaxed));
    #[cfg(target_os = "windows")]
    {
        let cpu_percent = sample_cpu_percent(&state);
        let memory_percent = sample_memory_percent();
        let (battery_percent, is_charging) = sample_battery();
        let hwnd = unsafe { GetForegroundWindow() };
        let window_title = read_window_title(hwnd);
        let scene = classify_scene(&window_title);
        let music_detected = audio_peak > 0.008;
        SystemStatus {
            cpu_percent,
            memory_percent,
            battery_percent,
            is_charging,
            window_title,
            scene,
            music_detected,
            audio_peak,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        SystemStatus {
            cpu_percent: 0,
            memory_percent: 0,
            battery_percent: None,
            is_charging: false,
            window_title: String::new(),
            scene: "idle",
            music_detected: false,
            audio_peak,
        }
    }
}

fn position_bottom_right(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.current_monitor() {
        let monitor_size = monitor.size();
        let monitor_pos = monitor.position();
        if let Ok(win_size) = window.outer_size() {
            let margin_x = 36;
            let margin_y = 64;
            let x = monitor_pos.x + monitor_size.width as i32 - win_size.width as i32 - margin_x;
            let y = monitor_pos.y + monitor_size.height as i32 - win_size.height as i32 - margin_y;
            let _ = window.set_position(PhysicalPosition::new(x, y));
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            manual_click_through: AtomicBool::new(false),
            cpu_sample: Mutex::new(CpuSample::default()),
            audio_peak_bits: AtomicU32::new(0),
            captured_screen: Mutex::new(None),
            pending_ocr_text: Mutex::new(None),
            shortcuts: Mutex::new(shortcuts::ShortcutConfig::default()),
            recording_shortcut: AtomicBool::new(false),
            tray_items: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            get_cursor_info,
            set_click_through,
            set_window_position,
            get_window_position,
            get_system_status,
            get_audio_peak,
            open_notes_window,
            open_translate_window,
            open_shortcuts_window,
            get_shortcut_config,
            save_shortcut_config,
            reset_shortcut_config,
            set_shortcut_recording,
            start_screen_capture,
            get_capture_image,
            cancel_screen_capture,
            finish_screen_capture,
            take_pending_ocr_text,
            ocr_image_base64,
            get_ocr_languages,
            translate_text,
            start_drag_main_window
        ])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                position_bottom_right(&window);
            }

            let loaded_shortcuts = shortcuts::load_config(app.handle());
            {
                let state = app.state::<AppState>();
                if let Ok(mut guard) = state.shortcuts.lock() {
                    *guard = loaded_shortcuts.clone();
                };
            }

            start_input_monitor(app.handle().clone());
            start_audio_monitor(app.handle().clone());

            let show_hide = MenuItem::with_id(
                app,
                "toggle_visible",
                format!("显示 / 隐藏宠物 ({})", loaded_shortcuts.toggle_visible.label),
                true,
                None::<&str>,
            )?;
            let open_notepad = MenuItem::with_id(
                app,
                "open_notepad",
                format!("打开备忘录 ({})", loaded_shortcuts.toggle_notes.label),
                true,
                None::<&str>,
            )?;
            let open_translate = MenuItem::with_id(
                app,
                "open_translate",
                format!(
                    "打开翻译 / OCR ({})",
                    loaded_shortcuts.toggle_translate.label
                ),
                true,
                None::<&str>,
            )?;
            let screen_ocr = MenuItem::with_id(
                app,
                "screen_ocr",
                format!("截图提取 & 翻译 ({})", loaded_shortcuts.screen_ocr.label),
                true,
                None::<&str>,
            )?;
            let open_shortcuts = MenuItem::with_id(
                app,
                "open_shortcuts",
                "快捷键设置…",
                true,
                None::<&str>,
            )?;

            {
                let state = app.state::<AppState>();
                if let Ok(mut guard) = state.tray_items.lock() {
                    *guard = Some(TrayShortcutItems {
                        show_hide: show_hide.clone(),
                        open_notepad: open_notepad.clone(),
                        open_translate: open_translate.clone(),
                        screen_ocr: screen_ocr.clone(),
                    });
                };
            }

            let always_on_top =
                CheckMenuItem::with_id(app, "always_on_top", "始终置顶", true, true, None::<&str>)?;
            let click_through = CheckMenuItem::with_id(
                app,
                "click_through",
                "锁定穿透（不响应点击）",
                true,
                false,
                None::<&str>,
            )?;
            let reset_pos =
                MenuItem::with_id(app, "reset_pos", "回到右下角", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit = MenuItem::with_id(app, "quit", "退出 MiniPet", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &show_hide,
                    &open_notepad,
                    &open_translate,
                    &screen_ocr,
                    &sep1,
                    &open_shortcuts,
                    &always_on_top,
                    &click_through,
                    &reset_pos,
                    &sep2,
                    &quit,
                ],
            )?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("MiniPet 桌面陪伴 (Alt+P 显隐)")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            let visible = window.is_visible().unwrap_or(true);
                            if visible {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    }
                })
                .on_menu_event(move |app, event| {
                    let Some(window) = app.get_webview_window("main") else {
                        return;
                    };
                    match event.id.as_ref() {
                        "toggle_visible" => {
                            let visible = window.is_visible().unwrap_or(true);
                            if visible {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                        "open_notepad" => {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = open_or_focus_notes_window(&app_handle, false);
                            });
                        }
                        "open_translate" => {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = open_or_focus_translate_window(&app_handle);
                            });
                        }
                        "screen_ocr" => {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = start_capture_overlay(&app_handle, false).await;
                            });
                        }
                        "open_shortcuts" => {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = open_or_focus_shortcuts_window(&app_handle);
                            });
                        }
                        "always_on_top" => {
                            if let Ok(checked) = always_on_top.is_checked() {
                                let _ = window.set_always_on_top(checked);
                            }
                        }
                        "click_through" => {
                            if let Ok(checked) = click_through.is_checked() {
                                let state = app.state::<AppState>();
                                state.manual_click_through.store(checked, Ordering::Relaxed);
                                let _ = window.set_ignore_cursor_events(checked);
                            }
                        }
                        "reset_pos" => {
                            let _ = window.show();
                            position_bottom_right(&window);
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
