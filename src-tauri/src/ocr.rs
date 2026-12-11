use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use image::{codecs::png::PngEncoder, ExtendedColorType, ImageEncoder};
use serde::Serialize;

#[derive(Clone, Serialize)]
pub struct OcrLanguage {
    pub tag: String,
    pub display_name: String,
}

#[derive(Clone)]
pub struct CapturedScreen {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    pub png_data_url: String,
}

#[derive(Clone, Serialize)]
pub struct CaptureInfoPayload {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub image_data_url: String,
}

fn encode_rgba_to_png(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut png_bytes = Vec::new();
    let encoder = PngEncoder::new(&mut png_bytes);
    encoder
        .write_image(rgba, width, height, ExtendedColorType::Rgba8)
        .map_err(|e| format!("PNG 编码失败: {e}"))?;
    Ok(png_bytes)
}

pub fn crop_captured_to_png(
    screen: &CapturedScreen,
    rx: f64,
    ry: f64,
    rw: f64,
    rh: f64,
) -> Result<Vec<u8>, String> {
    let w = screen.width as f64;
    let h = screen.height as f64;

    let x0 = (rx.clamp(0.0, 1.0) * w).round() as u32;
    let y0 = (ry.clamp(0.0, 1.0) * h).round() as u32;
    let mut cw = (rw.clamp(0.0, 1.0) * w).round() as u32;
    let mut ch = (rh.clamp(0.0, 1.0) * h).round() as u32;

    if x0 + cw > screen.width {
        cw = screen.width.saturating_sub(x0);
    }
    if y0 + ch > screen.height {
        ch = screen.height.saturating_sub(y0);
    }
    if cw < 4 || ch < 4 {
        return Err("选区太小，请重新框选".to_string());
    }

    let stride = (screen.width * 4) as usize;
    let crop_stride = (cw * 4) as usize;
    let mut cropped = vec![0u8; crop_stride * ch as usize];

    for row in 0..ch as usize {
        let src_start = (y0 as usize + row) * stride + (x0 as usize * 4);
        let dst_start = row * crop_stride;
        cropped[dst_start..dst_start + crop_stride]
            .copy_from_slice(&screen.rgba[src_start..src_start + crop_stride]);
    }

    encode_rgba_to_png(&cropped, cw, ch)
}

fn is_cjk(c: char) -> bool {
    matches!(
        c as u32,
        0x4E00..=0x9FFF
            | 0x3400..=0x4DBF
            | 0x3000..=0x303F
            | 0x3040..=0x309F
            | 0x30A0..=0x30FF
            | 0xFF00..=0xFFEF
            | 0x20000..=0x2A6DF
    )
}

/// Windows.Media.Ocr 识别中文时常在每个汉字之间插入空格，这里清理汉字与汉字/中文标点之间的多余空格
pub fn clean_ocr_text(raw: &str) -> String {
    let mut out_lines = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let chars: Vec<char> = trimmed.chars().collect();
        let mut cleaned = String::with_capacity(trimmed.len());
        for i in 0..chars.len() {
            let c = chars[i];
            if c == ' ' && i > 0 && i + 1 < chars.len() {
                let prev = chars[i - 1];
                let next = chars[i + 1];
                if is_cjk(prev) && is_cjk(next) {
                    continue;
                }
            }
            cleaned.push(c);
        }
        out_lines.push(cleaned);
    }
    out_lines.join("\n")
}

#[cfg(target_os = "windows")]
pub fn capture_cursor_monitor() -> Result<CapturedScreen, String> {
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, GetMonitorInfoW, MonitorFromPoint, ReleaseDC, SelectObject, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, MONITORINFO, MONITOR_DEFAULTTONEAREST, SRCCOPY,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    unsafe {
        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);

        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(hmon, &mut mi).as_bool() {
            return Err("无法获取当前显示器信息".to_string());
        }

        let rect = mi.rcMonitor;
        let x = rect.left;
        let y = rect.top;
        let width = (rect.right - rect.left).max(1) as u32;
        let height = (rect.bottom - rect.top).max(1) as u32;

        let hdc_screen = GetDC(HWND(std::ptr::null_mut()));
        if hdc_screen.is_invalid() {
            return Err("无法获取屏幕 DC".to_string());
        }

        let hdc_mem = CreateCompatibleDC(hdc_screen);
        if hdc_mem.is_invalid() {
            ReleaseDC(HWND(std::ptr::null_mut()), hdc_screen);
            return Err("无法创建内存 DC".to_string());
        }

        let hbmp = CreateCompatibleBitmap(hdc_screen, width as i32, height as i32);
        if hbmp.is_invalid() {
            let _ = DeleteDC(hdc_mem);
            ReleaseDC(HWND(std::ptr::null_mut()), hdc_screen);
            return Err("无法创建屏幕位图".to_string());
        }

        let old_obj = SelectObject(hdc_mem, hbmp);
        let blt_res = BitBlt(
            hdc_mem,
            0,
            0,
            width as i32,
            height as i32,
            hdc_screen,
            x,
            y,
            SRCCOPY,
        );

        let mut rgba = vec![0u8; (width as usize) * (height as usize) * 4];
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32,
                biHeight: -(height as i32), // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let lines = if blt_res.is_ok() {
            GetDIBits(
                hdc_mem,
                hbmp,
                0,
                height,
                Some(rgba.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        } else {
            0
        };

        SelectObject(hdc_mem, old_obj);
        let _ = DeleteObject(hbmp);
        let _ = DeleteDC(hdc_mem);
        ReleaseDC(HWND(std::ptr::null_mut()), hdc_screen);

        if blt_res.is_err() || lines == 0 {
            return Err("截屏失败，请重试".to_string());
        }

        // BGRA -> RGBA
        for px in rgba.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }

        let png_bytes = encode_rgba_to_png(&rgba, width, height)?;
        let png_data_url = format!("data:image/png;base64,{}", BASE64.encode(&png_bytes));

        Ok(CapturedScreen {
            x,
            y,
            width,
            height,
            rgba,
            png_data_url,
        })
    }
}

#[cfg(not(target_os = "windows"))]
pub fn capture_cursor_monitor() -> Result<CapturedScreen, String> {
    Err("当前平台暂不支持原生截屏".to_string())
}

#[cfg(target_os = "windows")]
pub fn list_ocr_languages() -> Vec<OcrLanguage> {
    use windows::Media::Ocr::OcrEngine;

    let Ok(langs) = OcrEngine::AvailableRecognizerLanguages() else {
        return Vec::new();
    };
    let mut list = Vec::new();
    let count = langs.Size().unwrap_or(0);
    for i in 0..count {
        if let Ok(lang) = langs.GetAt(i) {
            let tag = lang
                .LanguageTag()
                .map(|s| s.to_string())
                .unwrap_or_default();
            let display_name = lang
                .DisplayName()
                .map(|s| s.to_string())
                .unwrap_or_else(|_| tag.clone());
            if !tag.is_empty() {
                list.push(OcrLanguage { tag, display_name });
            }
        }
    }
    list
}

#[cfg(not(target_os = "windows"))]
pub fn list_ocr_languages() -> Vec<OcrLanguage> {
    Vec::new()
}

#[cfg(target_os = "windows")]
pub fn recognize_image_bytes(bytes: &[u8], lang_tag: Option<&str>) -> Result<String, String> {
    use windows::core::HSTRING;
    use windows::Globalization::Language;
    use windows::Graphics::Imaging::BitmapDecoder;
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    let stream =
        InMemoryRandomAccessStream::new().map_err(|e| format!("创建内存流失败: {e}"))?;
    let writer =
        DataWriter::CreateDataWriter(&stream).map_err(|e| format!("创建数据写入器失败: {e}"))?;
    writer
        .WriteBytes(bytes)
        .map_err(|e| format!("写入图片数据失败: {e}"))?;
    writer
        .StoreAsync()
        .map_err(|e| format!("提交图片数据失败: {e}"))?
        .get()
        .map_err(|e| format!("等待写入失败: {e}"))?;
    writer
        .FlushAsync()
        .map_err(|e| format!("刷新流失败: {e}"))?
        .get()
        .map_err(|e| format!("等待刷新失败: {e}"))?;
    let _ = writer.DetachStream();
    stream
        .Seek(0)
        .map_err(|e| format!("重置流位置失败: {e}"))?;

    let decoder = BitmapDecoder::CreateAsync(&stream)
        .map_err(|e| format!("图片解码初始化失败: {e}"))?
        .get()
        .map_err(|e| format!("图片解码失败，请确认图片格式有效: {e}"))?;

    let bitmap = decoder
        .GetSoftwareBitmapAsync()
        .map_err(|e| format!("获取位图失败: {e}"))?
        .get()
        .map_err(|e| format!("位图转换失败: {e}"))?;

    let engine = if let Some(tag) = lang_tag.filter(|t| !t.is_empty() && *t != "auto") {
        let htag = HSTRING::from(tag);
        let lang = Language::CreateLanguage(&htag)
            .map_err(|e| format!("无效的 OCR 语言标签 ({tag}): {e}"))?;
        if OcrEngine::IsLanguageSupported(&lang).unwrap_or(false) {
            OcrEngine::TryCreateFromLanguage(&lang)
                .map_err(|e| format!("初始化 {tag} OCR 引擎失败: {e}"))?
        } else {
            OcrEngine::TryCreateFromUserProfileLanguages()
                .map_err(|e| format!("系统未安装 {tag} OCR 语言包，且默认引擎不可用: {e}"))?
        }
    } else {
        OcrEngine::TryCreateFromUserProfileLanguages()
            .map_err(|e| format!("初始化系统 OCR 引擎失败（请在 Windows 设置中检查语言包）: {e}"))?
    };

    let result = engine
        .RecognizeAsync(&bitmap)
        .map_err(|e| format!("OCR 识别启动失败: {e}"))?
        .get()
        .map_err(|e| format!("OCR 识别失败: {e}"))?;

    let lines = result.Lines().map_err(|e| format!("读取识别结果失败: {e}"))?;
    let count = lines.Size().unwrap_or(0);
    let mut raw_lines = Vec::with_capacity(count as usize);
    for i in 0..count {
        if let Ok(line) = lines.GetAt(i) {
            if let Ok(text) = line.Text() {
                raw_lines.push(text.to_string());
            }
        }
    }

    Ok(clean_ocr_text(&raw_lines.join("\n")))
}

#[cfg(not(target_os = "windows"))]
pub fn recognize_image_bytes(_bytes: &[u8], _lang_tag: Option<&str>) -> Result<String, String> {
    Err("当前平台暂不支持 Windows 原生 OCR".to_string())
}
