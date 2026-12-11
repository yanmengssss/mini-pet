use serde::Serialize;
use serde_json::Value;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Clone, Serialize)]
pub struct TranslateResult {
    pub translated: String,
    pub detected_lang: String,
    pub target_lang: String,
    pub engine_used: &'static str,
}

static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
static BING_TOKEN_CACHE: OnceLock<Mutex<Option<(String, Instant)>>> = OnceLock::new();

fn client() -> &'static reqwest::Client {
    HTTP_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0")
            .build()
            .expect("failed to build reqwest client")
    })
}

fn contains_mostly_cjk(text: &str) -> bool {
    let mut cjk = 0usize;
    let mut letters = 0usize;
    for c in text.chars() {
        if c.is_whitespace() || c.is_ascii_punctuation() || c.is_ascii_digit() {
            continue;
        }
        letters += 1;
        if matches!(
            c as u32,
            0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0x3040..=0x30FF | 0xAC00..=0xD7AF
        ) {
            cjk += 1;
        }
    }
    letters > 0 && (cjk * 5 >= letters)
}

fn resolve_target_lang(text: &str, to: &str) -> String {
    if to.is_empty() || to == "auto" {
        if contains_mostly_cjk(text) {
            "en".to_string()
        } else {
            "zh-CN".to_string()
        }
    } else {
        to.to_string()
    }
}

fn map_lang_for_bing(code: &str) -> &str {
    match code {
        "zh-CN" | "zh" | "zh-Hans" => "zh-Hans",
        "zh-TW" | "zh-Hant" => "zh-Hant",
        other => other,
    }
}

fn map_lang_for_google(code: &str) -> &str {
    match code {
        "zh-Hans" | "zh" => "zh-CN",
        "zh-Hant" => "zh-TW",
        other => other,
    }
}

fn map_lang_for_mymemory(code: &str) -> &str {
    match code {
        "zh-Hans" | "zh" => "zh-CN",
        "zh-Hant" => "zh-TW",
        other => other,
    }
}

async fn get_bing_token() -> Result<String, String> {
    let cache = BING_TOKEN_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((token, fetched_at)) = guard.as_ref() {
            if fetched_at.elapsed() < Duration::from_secs(420) {
                return Ok(token.clone());
            }
        }
    }

    let resp = client()
        .get("https://edge.microsoft.com/translate/auth")
        .send()
        .await
        .map_err(|e| format!("Bing 鉴权连接失败: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Bing 鉴权失败: HTTP {}", resp.status()));
    }

    let token = resp
        .text()
        .await
        .map_err(|e| format!("读取 Bing 令牌失败: {e}"))?
        .trim()
        .to_string();

    if token.is_empty() {
        return Err("Bing 返回空令牌".to_string());
    }

    if let Ok(mut guard) = cache.lock() {
        *guard = Some((token.clone(), Instant::now()));
    }
    Ok(token)
}

async fn translate_bing(text: &str, from: &str, target: &str) -> Result<TranslateResult, String> {
    let token = get_bing_token().await?;
    let bing_to = map_lang_for_bing(target);
    let mut params: Vec<(&str, &str)> = vec![
        ("api-version", "3.0"),
        ("to", bing_to),
        ("includeSentenceLength", "true"),
    ];
    if !from.is_empty() && from != "auto" {
        params.push(("from", map_lang_for_bing(from)));
    }

    let body = serde_json::json!([{ "Text": text }]);
    let resp = client()
        .post("https://api-edge.cognitive.microsofttranslator.com/translate")
        .query(&params)
        .bearer_auth(&token)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Bing 翻译请求失败: {e}"))?;

    if resp.status().as_u16() == 401 {
        if let Some(cache) = BING_TOKEN_CACHE.get() {
            if let Ok(mut guard) = cache.lock() {
                *guard = None;
            }
        }
        return Err("Bing 令牌过期，请重试".to_string());
    }

    if !resp.status().is_success() {
        return Err(format!("Bing 翻译返回错误: HTTP {}", resp.status()));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 Bing 翻译结果失败: {e}"))?;

    let first = json
        .as_array()
        .and_then(|arr| arr.first())
        .ok_or_else(|| "Bing 翻译返回空数组".to_string())?;

    let translated = first
        .get("translations")
        .and_then(|t| t.as_array())
        .and_then(|arr| arr.first())
        .and_then(|item| item.get("text"))
        .and_then(|s| s.as_str())
        .ok_or_else(|| "Bing 翻译缺少译文字段".to_string())?
        .to_string();

    let detected_lang = first
        .get("detectedLanguage")
        .and_then(|d| d.get("language"))
        .and_then(|s| s.as_str())
        .unwrap_or(if from == "auto" { "" } else { from })
        .to_string();

    Ok(TranslateResult {
        translated,
        detected_lang,
        target_lang: target.to_string(),
        engine_used: "bing",
    })
}

async fn translate_google(text: &str, from: &str, target: &str) -> Result<TranslateResult, String> {
    let sl = if from.is_empty() || from == "auto" {
        "auto"
    } else {
        map_lang_for_google(from)
    };
    let tl = map_lang_for_google(target);

    let resp = client()
        .get("https://translate.googleapis.com/translate_a/single")
        .query(&[
            ("client", "gtx"),
            ("sl", sl),
            ("tl", tl),
            ("dt", "t"),
            ("q", text),
        ])
        .send()
        .await
        .map_err(|e| format!("Google 翻译请求失败: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Google 翻译返回错误: HTTP {}", resp.status()));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 Google 翻译结果失败: {e}"))?;

    let segments = json
        .get(0)
        .and_then(|v| v.as_array())
        .ok_or_else(|| "Google 翻译响应格式异常".to_string())?;

    let mut translated = String::new();
    for seg in segments {
        if let Some(part) = seg.get(0).and_then(|s| s.as_str()) {
            translated.push_str(part);
        }
    }

    let detected_lang = json
        .get(2)
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    Ok(TranslateResult {
        translated,
        detected_lang,
        target_lang: target.to_string(),
        engine_used: "google",
    })
}

async fn translate_mymemory(
    text: &str,
    from: &str,
    target: &str,
) -> Result<TranslateResult, String> {
    let src = if from.is_empty() || from == "auto" {
        if contains_mostly_cjk(text) {
            "zh-CN"
        } else {
            "en"
        }
    } else {
        map_lang_for_mymemory(from)
    };
    let dst = map_lang_for_mymemory(target);
    let langpair = format!("{src}|{dst}");

    let resp = client()
        .get("https://api.mymemory.translated.net/get")
        .query(&[("q", text), ("langpair", langpair.as_str())])
        .send()
        .await
        .map_err(|e| format!("MyMemory 翻译请求失败: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("MyMemory 翻译返回错误: HTTP {}", resp.status()));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 MyMemory 结果失败: {e}"))?;

    let translated = json
        .get("responseData")
        .and_then(|d| d.get("translatedText"))
        .and_then(|s| s.as_str())
        .ok_or_else(|| "MyMemory 缺少译文字段".to_string())?
        .to_string();

    Ok(TranslateResult {
        translated,
        detected_lang: src.to_string(),
        target_lang: target.to_string(),
        engine_used: "mymemory",
    })
}

pub async fn translate_text(
    text: &str,
    from: &str,
    to: &str,
    engine: &str,
) -> Result<TranslateResult, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(TranslateResult {
            translated: String::new(),
            detected_lang: String::new(),
            target_lang: to.to_string(),
            engine_used: "none",
        });
    }

    let target = resolve_target_lang(trimmed, to);

    match engine {
        "bing" => translate_bing(trimmed, from, &target).await,
        "google" => translate_google(trimmed, from, &target).await,
        "mymemory" => translate_mymemory(trimmed, from, &target).await,
        _ => {
            let mut errors = Vec::new();
            match translate_bing(trimmed, from, &target).await {
                Ok(res) => return Ok(res),
                Err(e) => errors.push(e),
            }
            match translate_google(trimmed, from, &target).await {
                Ok(res) => return Ok(res),
                Err(e) => errors.push(e),
            }
            match translate_mymemory(trimmed, from, &target).await {
                Ok(res) => return Ok(res),
                Err(e) => errors.push(e),
            }
            Err(format!("所有翻译源均不可用：{}", errors.join(" | ")))
        }
    }
}
