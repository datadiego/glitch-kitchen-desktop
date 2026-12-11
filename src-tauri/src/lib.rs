use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

static COUNTER: AtomicU64 = AtomicU64::new(0);
static THREAD_LIMIT: AtomicUsize = AtomicUsize::new(0); // 0 = auto
static CANCEL: AtomicBool = AtomicBool::new(false);
static RNG_STATE: std::sync::Mutex<Option<u64>> = std::sync::Mutex::new(None);

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn uid() -> String {
    let c = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{}-{}-{}", now_ms(), std::process::id(), c)
}

fn work_dir() -> PathBuf {
    let base = std::env::temp_dir().join("glitch-kitchen");
    let _ = fs::create_dir_all(&base);
    base
}

fn cleanup_work_dir(keep: &[String]) {
    let dir = work_dir();
    let keep_set: std::collections::HashSet<PathBuf> = keep.iter().map(|p| PathBuf::from(p)).collect();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if keep_set.contains(&path) { continue; }
            // remove old generated outputs, temps, and frame dirs; keep only explicitly kept files
            if path.is_dir() {
                let _ = fs::remove_dir_all(&path);
            } else {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OperationRecipe {
    pub id: String,
    #[serde(default)]
    pub args: serde_json::Map<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pipeline {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub recipe: Vec<OperationRecipe>,
    #[serde(default = "default_repeat")]
    pub repeat: u32,
}
fn default_repeat() -> u32 { 1 }

#[derive(Serialize)]
pub struct UploadResult {
    id: String,
    filename: String,
    path: String,
}

#[derive(Serialize)]
pub struct ProcessResult {
    success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    outputs: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn err(msg: impl Into<String>) -> ProcessResult {
    ProcessResult { success: false, output: None, outputs: None, error: Some(msg.into()) }
}

fn set_rng_seed(seed: u64) {
    let mut g = RNG_STATE.lock().unwrap_or_else(|e| e.into_inner());
    // mix so seed 0 is valid/distinct
    *g = Some(seed ^ 0x6A09E667F3BCC909);
}
fn clear_rng_seed() {
    let mut g = RNG_STATE.lock().unwrap_or_else(|e| e.into_inner());
    *g = None;
}
fn next_rand_u64() -> u64 {
    // Seeded mode: deterministic xorshift64*
    if let Ok(mut g) = RNG_STATE.lock() {
        if let Some(state) = g.as_mut() {
            let mut x = *state;
            if x == 0 { x = 0x9E3779B97F4A7C15; }
            x ^= x >> 12;
            x ^= x << 25;
            x ^= x >> 27;
            *state = x;
            return x.wrapping_mul(0x2545F4914F6CDD1D);
        }
    }
    // Unseeded: time/counter-based (previous behavior)
    let mut x = now_ms() ^ COUNTER.fetch_add(1, Ordering::Relaxed).wrapping_mul(0x9E3779B97F4A7C15);
    x ^= x >> 12;
    x ^= x << 25;
    x ^= x >> 27;
    x.wrapping_mul(0x2545F4914F6CDD1D)
}

fn resolve_random_value(v: &Value) -> Value {
    if let Value::String(s) = v {
        if s.contains(':') {
            let parts: Vec<&str> = s.split(':').collect();
            if parts.len() == 2 {
                if let (Ok(a), Ok(b)) = (parts[0].trim().parse::<f64>(), parts[1].trim().parse::<f64>()) {
                    let (min, max) = if a <= b { (a, b) } else { (b, a) };
                    let n = next_rand_u64();
                    let r = (n >> 11) as f64 / ((1u64 << 53) as f64);
                    let span = (max - min + 1.0).max(1.0);
                    let mut val = (min + (r * span).floor()).floor();
                    if val < min { val = min; }
                    if val > max { val = max; }
                    if min.fract() == 0.0 && max.fract() == 0.0 {
                        return Value::Number(serde_json::Number::from(val as i64));
                    }
                    return json!(val);
                }
            }
        }
    }
    v.clone()
}

fn resolve_args(args: &serde_json::Map<String, Value>) -> serde_json::Map<String, Value> {
    let mut out = serde_json::Map::new();
    for (k, v) in args {
        out.insert(k.clone(), resolve_random_value(v));
    }
    out
}

fn get_str(args: &serde_json::Map<String, Value>, key: &str) -> String {
    match args.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(v) => v.to_string().trim_matches('"').to_string(),
        None => String::new(),
    }
}
fn get_f64(args: &serde_json::Map<String, Value>, key: &str) -> f64 {
    match args.get(key) {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.parse().unwrap_or(0.0),
        _ => 0.0,
    }
}
fn get_i64(args: &serde_json::Map<String, Value>, key: &str) -> i64 { get_f64(args, key) as i64 }

pub fn build_magick_command(operations: &[OperationRecipe]) -> Vec<String> {
    let mut parts: Vec<String> = Vec::new();
    for op in operations {
        let args = resolve_args(&op.args);
        match op.id.as_str() {
            "resize" => {
                let width = get_i64(&args, "width");
                let height = get_i64(&args, "height");
                let interpolate = get_str(&args, "interpolate");
                let filter = get_str(&args, "filter");
                parts.extend(["-filter".into(), filter, "-interpolate".into(), interpolate, "-resize".into(), format!("{}x{}", width, height)]);
            }
            "scale" => {
                let scale = get_i64(&args, "scale");
                parts.extend(["-scale".into(), format!("{}%", scale)]);
            }
            "rotate" => { parts.extend(["-rotate".into(), get_str(&args, "degrees")]); }
            "sampling" => { parts.extend(["-sampling-factor".into(), get_str(&args, "factor")]); }
            "quality" => { parts.extend(["-quality".into(), get_str(&args, "value")]); }
            "saturate" => { parts.extend(["-modulate".into(), format!("100,{},100", get_str(&args, "amount"))]); }
            "modulate" => {
                let brightness = get_f64(&args, "brightness");
                let saturation = get_f64(&args, "saturation");
                let hue = get_f64(&args, "hue");
                let hue_value = 100.0 + (hue * 100.0 / 180.0);
                parts.extend(["-modulate".into(), format!("{},{},{}", brightness, saturation, hue_value)]);
            }
            "contrast" => {
                let v = get_f64(&args, "value");
                if v > 0.0 { parts.extend(["-sigmoidal-contrast".into(), format!("{},50%", v)]); }
                else if v < 0.0 { parts.extend(["+sigmoidal-contrast".into(), format!("{},50%", v.abs())]); }
            }
            "dither" => {
                let method = get_str(&args, "method");
                let levels = get_str(&args, "levels");
                if method.starts_with("ordered") {
                    parts.extend(["-ordered-dither".into(), method.replace("ordered-", "")]);
                } else if method != "None" {
                    parts.extend(["-dither".into(), method]);
                }
                parts.extend(["-colors".into(), levels]);
            }
            "posterize" => { parts.extend(["-posterize".into(), get_str(&args, "levels")]); }
            "threshold" => { parts.extend(["-threshold".into(), format!("{}%", get_str(&args, "value"))]); }
            "normalize" => { parts.push("-normalize".into()); }
            "gamma" => { parts.extend(["-gamma".into(), get_str(&args, "value")]); }
            "level" => { parts.extend(["-level".into(), format!("{}%,{}%,{}", get_str(&args, "black"), get_str(&args, "white"), get_str(&args, "gamma"))]); }
            "grayscale" => { parts.extend(["-grayscale".into(), get_str(&args, "method")]); }
            "quantize" => {
                let pattern = get_str(&args, "pattern");
                if pattern != "none" { parts.extend(["-ordered-dither".into(), pattern]); }
                parts.extend(["-colors".into(), get_str(&args, "colors")]);
            }
            "blur" => { parts.extend(["-blur".into(), format!("0x{}", get_str(&args, "radius"))]); }
            "sharpen" => { parts.extend(["-sharpen".into(), format!("0x{}", get_str(&args, "radius"))]); }
            "spread" => { parts.extend(["-spread".into(), get_str(&args, "amount")]); }
            "noise" => {
                let ntype = get_str(&args, "type");
                let amount = get_f64(&args, "amount");
                let high = get_f64(&args, "high");
                if ntype == "RandomThreshold" {
                    parts.extend(["-random-threshold".into(), format!("{},{}", amount as i64, high as i64)]);
                } else if ntype == "RandomColor" {
                    let mix = amount / 100.0;
                    parts.extend(["-fx".into(), format!("u*{}+rand()*{}", 1.0 - mix, mix)]);
                } else {
                    parts.extend(["-statistic".into(), "NonPeak".into(), (amount as i64).to_string()]);
                }
            }
            "shade" => { parts.extend(["-shade".into(), format!("{}x{}", get_str(&args, "azimuth"), get_str(&args, "elevation"))]); }
            "swirl" => { parts.extend(["-swirl".into(), get_str(&args, "degrees")]); }
            "wave" => { parts.extend(["-wave".into(), format!("{}x{}", get_str(&args, "amplitude"), get_str(&args, "wavelength"))]); }
            "solarize" => { parts.extend(["-solarize".into(), format!("{}%", get_str(&args, "threshold"))]); }
            "monochrome" => { parts.push("-monochrome".into()); }
            "negate" => { parts.push("-negate".into()); }
            "flip" => { parts.push("-flip".into()); }
            "flop" => { parts.push("-flop".into()); }
            "shift-rgb" => {
                let red_x = get_i64(&args, "redX"); let red_y = get_i64(&args, "redY");
                let green_x = get_i64(&args, "greenX"); let green_y = get_i64(&args, "greenY");
                let blue_x = get_i64(&args, "blueX"); let blue_y = get_i64(&args, "blueY");
                parts.extend(["-colorspace".into(), "RGB".into(), "-separate".into(), "-bias".into(), "0".into(), "-set".into(), "colorspace".into(), "RGB".into(),
                    "(".into(), "-clone".into(), "0".into(), "-roll".into(), format!("+{}+{}", red_x, red_y), ")".into(),
                    "(".into(), "-clone".into(), "1".into(), "-roll".into(), format!("+{}+{}", green_x, green_y), ")".into(),
                    "(".into(), "-clone".into(), "2".into(), "-roll".into(), format!("+{}+{}", blue_x, blue_y), ")".into(),
                    "-delete".into(), "0-2".into(), "-set".into(), "colorspace".into(), "RGB".into(), "-combine".into()]);
            }
            "shift-cmyk" => {
                let cx = get_i64(&args, "cyanX"); let cy = get_i64(&args, "cyanY");
                let mx = get_i64(&args, "magentaX"); let my = get_i64(&args, "magentaY");
                let yx = get_i64(&args, "yellowX"); let yy = get_i64(&args, "yellowY");
                let kx = get_i64(&args, "blackX"); let ky = get_i64(&args, "blackY");
                parts.extend(["-colorspace".into(), "CMYK".into(), "-separate".into(), "-bias".into(), "0".into(), "-set".into(), "colorspace".into(), "CMYK".into(),
                    "(".into(), "-clone".into(), "0".into(), "-roll".into(), format!("+{}+{}", cx, cy), ")".into(),
                    "(".into(), "-clone".into(), "1".into(), "-roll".into(), format!("+{}+{}", mx, my), ")".into(),
                    "(".into(), "-clone".into(), "2".into(), "-roll".into(), format!("+{}+{}", yx, yy), ")".into(),
                    "(".into(), "-clone".into(), "3".into(), "-roll".into(), format!("+{}+{}", kx, ky), ")".into(),
                    "-delete".into(), "0-3".into(), "-set".into(), "colorspace".into(), "CMYK".into(), "-combine".into()]);
            }
            "shift-ycbcr" => {
                let yx = get_i64(&args, "yX"); let yy = get_i64(&args, "yY");
                let cbx = get_i64(&args, "cbX"); let cby = get_i64(&args, "cbY");
                let crx = get_i64(&args, "crX"); let cry = get_i64(&args, "crY");
                parts.extend(["-colorspace".into(), "YCbCr".into(), "-separate".into(), "-bias".into(), "0".into(), "-set".into(), "colorspace".into(), "YCbCr".into(),
                    "(".into(), "-clone".into(), "0".into(), "-roll".into(), format!("+{}+{}", yx, yy), ")".into(),
                    "(".into(), "-clone".into(), "1".into(), "-roll".into(), format!("+{}+{}", cbx, cby), ")".into(),
                    "(".into(), "-clone".into(), "2".into(), "-roll".into(), format!("+{}+{}", crx, cry), ")".into(),
                    "-delete".into(), "0-2".into(), "-set".into(), "colorspace".into(), "YCbCr".into(), "-combine".into()]);
            }
            "implode" => { parts.extend(["-implode".into(), get_str(&args, "amount")]); }
            "roll" => { parts.extend(["-roll".into(), format!("+{}+{}", get_str(&args, "x"), get_str(&args, "y"))]); }
            "attenuate" => {
                parts.extend(["-attenuate".into(), get_str(&args, "amount")]);
                let noise = get_str(&args, "noise");
                if noise != "gaussian" { parts.extend(["+noise".into(), noise.trim().to_string()]); }
            }
            "shear" => { parts.extend(["-shear".into(), format!("{}x{}", get_str(&args, "x"), get_str(&args, "y"))]); }
            "tint" => {
                let color = get_str(&args, "color");
                let hex = if color.starts_with('#') { color } else { format!("#{}", color) };
                let amount = get_f64(&args, "amount").min(100.0);
                parts.extend(["-fill".into(), hex, "-tint".into(), format!("{}%", amount as i64)]);
            }
            "remap" => {
                let dither = get_str(&args, "dither");
                let palette_val = args.get("palette").cloned().unwrap_or(Value::Array(vec![]));
                let colors: Vec<String> = match palette_val {
                    Value::Array(arr) => arr.iter().map(|v| v.as_str().unwrap_or("").to_string()).filter(|s| !s.is_empty()).collect(),
                    Value::String(s) => vec![s],
                    _ => vec![],
                };
                if !colors.is_empty() {
                    if dither != "none" {
                        if dither.starts_with("ordered") { parts.extend(["-ordered-dither".into(), dither.replace("ordered-", "")]); }
                        else { parts.extend(["-dither".into(), dither]); }
                    }
                    parts.push("(".into());
                    for c in colors {
                        let hex = if c.starts_with('#') { c } else { format!("#{}", c) };
                        parts.push(format!("xc:{}", hex));
                    }
                    parts.extend(["+append".into(), "-write".into(), "mpr:palette".into(), "+delete".into(), ")".into(), "-remap".into(), "mpr:palette".into()]);
                }
            }
            "convert-jpg" => {
                let quality = get_i64(&args, "quality").clamp(1, 100);
                let sampling = get_str(&args, "sampling");
                let dct = get_str(&args, "dct");
                let smooth = get_i64(&args, "smooth").clamp(0, 100);
                let interlace = get_str(&args, "interlace");
                let strip = get_str(&args, "strip");
                let flatten = get_str(&args, "flatten");
                let background = get_str(&args, "background");
                if flatten == "true" {
                    let hex = if background.starts_with('#') { background } else { format!("#{}", background) };
                    parts.extend(["-background".into(), hex, "-alpha".into(), "remove".into(), "-alpha".into(), "off".into()]);
                }
                if !sampling.is_empty() { parts.extend(["-sampling-factor".into(), sampling]); }
                if !dct.is_empty() { parts.extend(["-define".into(), format!("jpeg:dct-method={}", dct)]); }
                if smooth > 0 { parts.extend(["-define".into(), format!("jpeg:smoothing-threshold={}", smooth)]); }
                if !interlace.is_empty() && interlace != "None" { parts.extend(["-interlace".into(), interlace]); }
                if strip == "true" { parts.push("-strip".into()); }
                parts.extend(["-quality".into(), quality.to_string()]);
            }
            "convert-webp" => {
                let quality = get_i64(&args, "quality").clamp(0, 100);
                let method = get_i64(&args, "method").clamp(0, 6);
                let lossless = get_str(&args, "lossless");
                let preset = get_str(&args, "preset");
                let alpha_quality = get_i64(&args, "alpha_quality").clamp(0, 100);
                let strip = get_str(&args, "strip");
                if !preset.is_empty() && preset != "default" { parts.extend(["-define".into(), format!("webp:image-hint={}", preset)]); }
                parts.extend(["-define".into(), format!("webp:method={}", method)]);
                parts.extend(["-define".into(), format!("webp:lossless={}", if lossless == "true" { "true" } else { "false" })]);
                parts.extend(["-define".into(), format!("webp:alpha-quality={}", alpha_quality)]);
                if strip == "true" { parts.push("-strip".into()); }
                parts.extend(["-quality".into(), quality.to_string()]);
            }
            "convert-png" => {
                let palette_colors = get_i64(&args, "palette_colors").clamp(0, 256);
                let dither = get_str(&args, "dither");
                let png_quality = get_i64(&args, "png_quality").clamp(0, 100);
                let strip = get_str(&args, "strip");
                if palette_colors >= 2 {
                    if dither == "None" { parts.push("+dither".into()); }
                    else { parts.extend(["-dither".into(), dither]); }
                    parts.extend(["-colors".into(), palette_colors.to_string()]);
                }
                if strip == "true" { parts.push("-strip".into()); }
                parts.extend(["-quality".into(), png_quality.to_string()]);
            }
            "convert-gif" => {
                let colors = get_i64(&args, "colors").clamp(2, 256);
                let dither = get_str(&args, "dither");
                let strip = get_str(&args, "strip");
                if dither == "None" { parts.push("+dither".into()); }
                else { parts.extend(["-dither".into(), dither]); }
                parts.extend(["-colors".into(), colors.to_string()]);
                if strip == "true" { parts.push("-strip".into()); }
            }
            _ => { /* unknown op, ignore */ }
        }
    }
    parts
}

fn magick_threads() -> String {
    let configured = THREAD_LIMIT.load(Ordering::Relaxed);
    if configured > 0 {
        return configured.to_string();
    }
    std::thread::available_parallelism().map(|n| n.get().to_string()).unwrap_or_else(|_| "4".to_string())
}

#[tauri::command]
fn set_thread_limit(threads: usize) -> usize {
    THREAD_LIMIT.store(threads, Ordering::Relaxed);
    threads
}

#[tauri::command]
fn get_thread_limit() -> usize {
    THREAD_LIMIT.load(Ordering::Relaxed)
}

#[tauri::command]
fn get_max_threads() -> usize {
    std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4)
}

#[tauri::command]
async fn open_file(path: String, app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_path(path, None::<String>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_output_as(source_path: String, app: tauri::AppHandle) -> Result<Option<String>, String> {
    let source = PathBuf::from(&source_path);
    if !source.exists() {
        return Err("File not found".into());
    }
    let default_name = source.file_name().and_then(|n| n.to_str()).unwrap_or("output.png").to_string();
    let ext = source.extension().and_then(|e| e.to_str()).unwrap_or("png").to_string();
    let file_path = app.dialog()
        .file()
        .set_file_name(&default_name)
        .add_filter("Image", &[&ext, "png", "jpg", "jpeg", "gif", "webp"])
        .blocking_save_file();

    let Some(dest) = file_path else {
        return Ok(None); // user cancelled
    };
    let dest_path = dest.into_path().map_err(|e| e.to_string())?;
    fs::copy(&source, &dest_path).map_err(|e| e.to_string())?;
    Ok(Some(dest_path.to_string_lossy().to_string()))
}

#[tauri::command]
fn read_image_bytes(path: String) -> Result<Vec<u8>, String> {
    fs::read(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_pipelines_file(state: Value, app: tauri::AppHandle) -> Result<bool, String> {
    let file_path = app.dialog()
        .file()
        .set_file_name("glitch-kitchen.json")
        .add_filter("JSON", &["json"])
        .blocking_save_file();
    let Some(dest) = file_path else { return Ok(false); };
    let dest_path = dest.into_path().map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(&state).map_err(|e| e.to_string())?;
    fs::write(dest_path, json).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
async fn load_pipelines_file(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    let file_path = app.dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(src) = file_path else { return Ok(None); };
    let src_path = src.into_path().map_err(|e| e.to_string())?;
    let content = fs::read_to_string(src_path).map_err(|e| e.to_string())?;
    let value: Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    Ok(Some(value))
}

#[tauri::command]
fn cancel_processing() {
    CANCEL.store(true, Ordering::Relaxed);
}

#[tauri::command]
fn send_notification(title: String, body: String) {
    std::thread::spawn(move || {
        #[cfg(target_os = "linux")]
        {
            let _ = Command::new("notify-send")
                .args(["--app-name=Glitch Kitchen", &title, &body])
                .status();
        }

        #[cfg(target_os = "windows")]
        {
            // Native toast via PowerShell/.NET (no extra app deps)
            let ps = format!(
                "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null;                  $t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02);                  $txt = $t.GetElementsByTagName('text');                  $txt.Item(0).AppendChild($t.CreateTextNode('{}')) > $null;                  $txt.Item(1).AppendChild($t.CreateTextNode('{}')) > $null;                  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Glitch Kitchen').Show([Windows.UI.Notifications.ToastNotification]::new($t));",
                title.replace("'", "''"),
                body.replace("'", "''")
            );
            let _ = Command::new("powershell")
                .args(["-NoProfile", "-Command", &ps])
                .status();
        }

                        #[cfg(target_os = "macos")]
        {
            let body = body.replace('"', "'");
            let title = title.replace('"', "'");
            let script = format!("display notification \"{}\" with title \"{}\"", body, title);
            let _ = Command::new("osascript").args(["-e", &script]).status();
        }
    });
}

#[tauri::command]
fn play_beep(volume: Option<f32>) {
    // Try common system players; no extra app deps.
    let vol = volume.unwrap_or(0.1).clamp(0.0, 1.0);
    if vol <= 0.0 { return; }
    std::thread::spawn(move || {
        #[cfg(target_os = "windows")]
        {
            let _ = vol; // Windows console beep has no volume control
            let _ = Command::new("powershell")
                .args(["-NoProfile", "-Command", "[console]::beep(880,180)"])
                .status();
            return;
        }

        #[cfg(not(target_os = "windows"))]
        {
            let path = std::env::temp_dir().join("glitch-kitchen-beep.wav");
            let wav = make_beep_wav(880.0, 180, vol); // 180ms
            if fs::write(&path, wav).is_err() { return; }
            let p = path.to_string_lossy().to_string();
            let candidates: &[(&str, &[&str])] = &[
                ("pw-play", &[&p]),
                ("paplay", &[&p]),
                ("aplay", &["-q", &p]),
                ("canberra-gtk-play", &["-f", &p]),
            ];
            for (cmd, args) in candidates {
                if let Ok(status) = Command::new(cmd).args(*args).status() {
                    if status.success() {
                        let _ = fs::remove_file(&path);
                        return;
                    }
                }
            }
            let _ = fs::remove_file(&path);
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn make_beep_wav(freq_hz: f32, duration_ms: u32, volume: f32) -> Vec<u8> {
    let sample_rate: u32 = 22050;
    let samples = (sample_rate as usize * duration_ms as usize) / 1000;
    let mut data = Vec::with_capacity(44 + samples * 2);
    let data_len = (samples * 2) as u32;
    let file_len = 36 + data_len;
    data.extend_from_slice(b"RIFF");
    data.extend_from_slice(&file_len.to_le_bytes());
    data.extend_from_slice(b"WAVEfmt ");
    data.extend_from_slice(&16u32.to_le_bytes()); // pcm chunk size
    data.extend_from_slice(&1u16.to_le_bytes());  // pcm
    data.extend_from_slice(&1u16.to_le_bytes());  // mono
    data.extend_from_slice(&sample_rate.to_le_bytes());
    data.extend_from_slice(&(sample_rate * 2).to_le_bytes()); // byte rate
    data.extend_from_slice(&2u16.to_le_bytes());  // block align
    data.extend_from_slice(&16u16.to_le_bytes()); // bits
    data.extend_from_slice(b"data");
    data.extend_from_slice(&data_len.to_le_bytes());
    for i in 0..samples {
        let t = i as f32 / sample_rate as f32;
        let env = (1.0 - (i as f32 / samples as f32)).max(0.0);
        let s = (2.0 * std::f32::consts::PI * freq_hz * t).sin();
        let amp = (s * env * volume.clamp(0.0, 1.0) * i16::MAX as f32) as i16;
        data.extend_from_slice(&amp.to_le_bytes());
    }
    data
}

fn run_magick(args: &[String]) -> Result<(), String> {
    if CANCEL.load(Ordering::Relaxed) { return Err("Cancelled".to_string()); }
    let threads = magick_threads();
    let mut child = Command::new("magick")
        .args(args)
        .env("MAGICK_THREAD_LIMIT", &threads)
        .env("OMP_NUM_THREADS", &threads)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to run magick: {}", e))?;

    loop {
        if CANCEL.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Cancelled".to_string());
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                if status.success() { return Ok(()); }
                let mut stderr = String::new();
                if let Some(mut s) = child.stderr.take() {
                    use std::io::Read;
                    let _ = s.read_to_string(&mut stderr);
                }
                return Err(if stderr.trim().is_empty() { "magick failed".into() } else { stderr });
            }
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(30)),
            Err(e) => return Err(format!("Failed to wait for magick: {}", e)),
        }
    }
}

fn run_magick_output(args: &[String]) -> Result<String, String> {
    let threads = magick_threads();
    let out = Command::new("magick")
        .args(args)
        .env("MAGICK_THREAD_LIMIT", &threads)
        .env("OMP_NUM_THREADS", &threads)
        .output()
        .map_err(|e| format!("Failed to run magick: {}", e))?;
    if out.status.success() { Ok(String::from_utf8_lossy(&out.stdout).to_string()) } else { Err(String::from_utf8_lossy(&out.stderr).to_string()) }
}

fn is_gif(path: &str) -> bool { path.to_lowercase().ends_with(".gif") }

fn has_quality(recipe: &[OperationRecipe]) -> bool { recipe.iter().any(|op| op.id == "quality" || op.id == "convert-jpg") }
fn format_arg(recipe: &[OperationRecipe]) -> Option<String> {
    recipe.iter().rev().find_map(|op| {
        if op.id == "format" { op.args.get("type").and_then(|v| v.as_str()).map(|s| s.to_string()) }
        else if op.id == "convert-jpg" { Some("jpg".to_string()) }
        else if op.id == "convert-webp" { Some("webp".to_string()) }
        else if op.id == "convert-png" { Some("png".to_string()) }
        else if op.id == "convert-gif" { Some("gif".to_string()) }
        else { None }
    })
}

fn process_pipeline(pipeline: &Pipeline, input: &str, output_path: &str, final_ext: &str, client_dir: &Path, progress: &dyn Fn(usize, usize, &str, &str)) -> Result<String, String> {
    let recipe: Vec<OperationRecipe> = pipeline.recipe.iter().filter(|op| op.id != "seed" && op.id != "note").cloned().collect();
    if recipe.is_empty() { return Ok(input.to_string()); }
    let repeat = pipeline.repeat.max(1);
    let module_count = recipe.len().max(1);
    let total_steps = (repeat as usize) * module_count;

    let mut current = input.to_string();
    let mut temp_files: Vec<PathBuf> = Vec::new();
    for i in 0..repeat {
        if CANCEL.load(Ordering::Relaxed) {
            for f in &temp_files { let _ = fs::remove_file(f); }
            return Err("Cancelled".to_string());
        }
        let is_last_iter = i == repeat - 1;

        // Run modules one by one so we can report real-time module progress.
        // Intermediates use .miff (lossless) except the final output which uses the target format.
        let mut iter_input = current.clone();
        for (m, op) in recipe.iter().enumerate() {
            if CANCEL.load(Ordering::Relaxed) {
                for f in &temp_files { let _ = fs::remove_file(f); }
                return Err("Cancelled".to_string());
            }
            let is_last_module = m == module_count - 1;
            let step_num = (i as usize) * module_count + m + 1;
            let op_name = if op.id.trim().is_empty() { format!("module {}", m + 1) } else { op.id.clone() };
            let module_label = format!("{} ({}/{})", op_name, m + 1, module_count);
            progress(step_num, total_steps, &format!("Repeat {}/{}", i + 1, repeat), &module_label);

            let target = if is_last_iter && is_last_module {
                output_path.to_string()
            } else if is_last_module {
                // end of iteration but not last iteration: preserve target format for lossy accumulation
                let p = client_dir.join(format!("temp-{}-{}.{}", uid(), i, final_ext));
                temp_files.push(p.clone());
                p.to_string_lossy().to_string()
            } else {
                // intermediate module: lossless
                let p = client_dir.join(format!("temp-{}-{}-{}.miff", uid(), i, m));
                temp_files.push(p.clone());
                p.to_string_lossy().to_string()
            };

            let mut magick_args: Vec<String> = vec![iter_input.clone()];
            magick_args.extend(build_magick_command(&[op.clone()]));
            magick_args.push(target.clone());
            if let Err(e) = run_magick(&magick_args) {
                for f in &temp_files { let _ = fs::remove_file(f); }
                return Err(e);
            }
            iter_input = target;
        }

        if !is_last_iter { current = iter_input; }
    }
    for f in &temp_files { let _ = fs::remove_file(f); }
    Ok(output_path.to_string())
}

fn apply_pipelines(input_file: &str, pipelines: &[Pipeline], output_path: &str, final_ext: &str, client_dir: &Path, progress: &dyn Fn(usize, usize, &str, &str)) -> Result<String, String> {
    let mut current = input_file.to_string();
    let mut temp_files: Vec<PathBuf> = Vec::new();
    let active: Vec<&Pipeline> = pipelines.iter().filter(|p| p.recipe.iter().any(|op| op.id != "seed" && op.id != "note")).collect();
    let total_steps: usize = active.iter().map(|p| {
        let n = p.recipe.iter().filter(|op| op.id != "seed" && op.id != "note").count().max(1);
        (p.repeat.max(1) as usize) * n
    }).sum();
    let mut base: usize = 0;

    for i in 0..active.len() {
        let pipeline = active[i];
        let is_last = i == active.len() - 1;
        let next = if is_last { None } else { Some(active[i + 1]) };
        let pipeline_has_quality = has_quality(&pipeline.recipe);
        let pipeline_has_format = format_arg(&pipeline.recipe);
        let next_has_format = next.and_then(|p| format_arg(&p.recipe));
        let next_has_quality = next.map(|p| has_quality(&p.recipe)).unwrap_or(false);
        let pipeline_ext = pipeline_has_format.clone()
            .unwrap_or_else(|| if pipeline_has_quality { "jpg".into() } else { next_has_format.unwrap_or_else(|| if next_has_quality { "jpg".into() } else { final_ext.into() }) });

        let target = if is_last {
            output_path.to_string()
        } else {
            let p = client_dir.join(format!("pipeline-{}-{}.{}", uid(), i, pipeline_ext));
            let s = p.to_string_lossy().to_string();
            temp_files.push(p);
            s
        };

        let pipeline_name = if pipeline.name.trim().is_empty() { format!("Pipeline {}", i + 1) } else { pipeline.name.clone() };
        let real_count = pipeline.recipe.iter().filter(|op| op.id != "seed" && op.id != "note").count().max(1);
        let pipeline_steps = (pipeline.repeat.max(1) as usize) * real_count;
        let p_progress = |done: usize, _local_total: usize, msg: &str, module: &str| {
            let global_done = base + done;
            let prefix = if active.len() > 1 { format!("[{}/{} {}] ", i + 1, active.len(), pipeline_name) } else { String::new() };
            let detail = format!("{}{}", prefix, msg);
            progress(global_done, total_steps, &detail, module);
        };

        match process_pipeline(pipeline, &current, &target, &pipeline_ext, client_dir, &p_progress) {
            Ok(result) => current = result,
            Err(e) => {
                for f in &temp_files { let _ = fs::remove_file(f); }
                return Err(e);
            }
        }
        base += pipeline_steps;
    }

    for f in &temp_files { let _ = fs::remove_file(f); }

    if current == input_file {
        run_magick(&[current.clone(), output_path.to_string()])?;
    }
    Ok(output_path.to_string())
}

fn process_gif_animated(input_file: &str, pipelines: &[Pipeline], output_path: &str, client_dir: &Path, progress: &dyn Fn(usize, usize, &str, &str)) -> Result<String, String> {
    let frames_dir = client_dir.join(format!("frames-{}", uid()));
    fs::create_dir_all(&frames_dir).map_err(|e| e.to_string())?;

    let res = (|| -> Result<String, String> {
        let pattern = frames_dir.join("frame-%d.png").to_string_lossy().to_string();
        run_magick(&[input_file.to_string(), "-coalesce".into(), pattern])?;

        let mut frames: Vec<PathBuf> = fs::read_dir(&frames_dir).map_err(|e| e.to_string())?
            .filter_map(|e| e.ok()).map(|e| e.path())
            .filter(|p| {
                let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
                name.starts_with("frame-") && name.ends_with(".png")
            }).collect();
        frames.sort_by_key(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            name.trim_start_matches("frame-").trim_end_matches(".png").parse::<i32>().unwrap_or(0)
        });
        if frames.is_empty() { return Err("No frames found in GIF".into()); }

        let delays_raw = run_magick_output(&["identify".into(), "-format".into(), "%T\n".into(), input_file.to_string()]).unwrap_or_default();
        let parsed_delays: Vec<i64> = delays_raw.trim().lines().filter_map(|l| l.trim().parse::<i64>().ok()).collect();
        let delays: Vec<i64> = frames.iter().enumerate().map(|(i, _)| {
            let d = parsed_delays.get(i).copied().unwrap_or(10);
            if d > 0 { d } else { 10 }
        }).collect();

        let mut processed: Vec<String> = vec![String::new(); frames.len()];
        let max_jobs = std::thread::available_parallelism().map(|n| n.get().clamp(2, 4)).unwrap_or(2);
        let mut i = 0;
        while i < frames.len() {
            if CANCEL.load(Ordering::Relaxed) { return Err("Cancelled".to_string()); }
            progress(i.min(frames.len()), frames.len(), &format!("GIF frame {}/{}", (i + 1).min(frames.len()), frames.len()), "");
            let end = (i + max_jobs).min(frames.len());
            let mut handles = Vec::new();
            for idx in i..end {
                let frame = frames[idx].clone();
                let frame_out = frames_dir.join(format!("out-{}.png", idx));
                let pipelines = pipelines.to_vec();
                let client_dir = client_dir.to_path_buf();
                handles.push(std::thread::spawn(move || -> (usize, Result<String, String>) {
                    let noop = |_d: usize, _t: usize, _m: &str, _mod: &str| {};
                    let r = apply_pipelines(&frame.to_string_lossy(), &pipelines, &frame_out.to_string_lossy(), "png", &client_dir, &noop);
                    (idx, r)
                }));
            }
            for h in handles {
                let (idx, r) = h.join().map_err(|_| "Frame thread panicked".to_string())?;
                processed[idx] = r?;
            }
            i = end;
            progress(i.min(frames.len()), frames.len(), &format!("GIF frame {}/{}", i.min(frames.len()), frames.len()), "");
        }

        let mut combine: Vec<String> = vec!["-loop".into(), "0".into()];
        for (i, p) in processed.iter().enumerate() {
            combine.push("-delay".into());
            combine.push(delays.get(i).copied().unwrap_or(10).to_string());
            combine.push(p.clone());
        }
        combine.push(output_path.to_string());
        run_magick(&combine)?;
        Ok(output_path.to_string())
    })();

    let _ = fs::remove_dir_all(&frames_dir);
    res
}

#[tauri::command]
fn get_operations() -> Value {
    serde_json::from_str(include_str!("../operations.json")).unwrap_or(json!([]))
}

fn pipelines_dir_candidates(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        out.push(cwd.join("src-tauri").join("pipelines"));
        out.push(cwd.join("pipelines"));
    }
    if let Ok(resource_dir) = app.path().resource_dir() {
        out.push(resource_dir.join("pipelines"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            out.push(dir.join("pipelines"));
        }
    }
    out
}

fn resolve_pipelines_dir(app: &tauri::AppHandle, custom_dir: Option<&str>) -> Option<PathBuf> {
    // If user configured a directory, use it (if it exists).
    if let Some(d) = custom_dir {
        let d = d.trim();
        if !d.is_empty() {
            let p = PathBuf::from(d);
            if p.is_dir() { return Some(p); }
        }
    }
    // Use a single source dir to avoid "ghost" presets from merged locations.
    // Prefer the first existing candidate that contains pipeline json files.
    let mut first_existing: Option<PathBuf> = None;
    for dir in pipelines_dir_candidates(app) {
        if dir.is_dir() {
            if first_existing.is_none() { first_existing = Some(dir.clone()); }
            let has_json = fs::read_dir(&dir).ok().into_iter().flat_map(|e| e.flatten()).any(|e| {
                e.path().extension().and_then(|x| x.to_str()) == Some("json")
            });
            if has_json { return Some(dir); }
        }
    }
    first_existing
}

#[tauri::command]
fn list_pipelines(app: tauri::AppHandle, dir: Option<String>) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    if let Some(dir) = resolve_pipelines_dir(&app, dir.as_deref()) {
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) == Some("json") {
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        files.push(name.to_string());
                    }
                }
            }
        }
    }
    files.sort();
    files
}

#[tauri::command]
fn read_pipeline(name: String, app: tauri::AppHandle, dir: Option<String>) -> Result<Value, String> {
    // prevent path traversal
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("Invalid pipeline name".into());
    }
    let dir = resolve_pipelines_dir(&app, dir.as_deref()).ok_or_else(|| "Pipelines directory not found".to_string())?;
    let path = dir.join(&name);
    if !path.is_file() {
        return Err("Unknown pipeline".into());
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

#[tauri::command]
fn upload_image(name: String, bytes: Vec<u8>) -> Result<UploadResult, String> {
    let dir = work_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let base = Path::new(&name).file_name().and_then(|n| n.to_str()).unwrap_or("image");
    let filename = format!("{}-{}", now_ms(), base);
    let path = dir.join(&filename);
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    let id = filename.rsplit_once('.').map(|(a, _)| a.to_string()).unwrap_or_else(|| filename.clone());
    Ok(UploadResult { id, filename, path: path.to_string_lossy().to_string() })
}

fn emit_progress(app: &tauri::AppHandle, done: usize, total: usize, message: &str, detail_done: usize, detail_total: usize, detail_message: &str, module_message: &str) {
    let percent = if total == 0 { 100 } else { ((done as f64 / total as f64) * 100.0).round() as i32 };
    let detail_percent = if detail_total == 0 { 0 } else { ((detail_done as f64 / detail_total as f64) * 100.0).round() as i32 };
    let payload = json!({
        "done": done,
        "total": total,
        "percent": percent,
        "message": message,
        "detailDone": detail_done,
        "detailTotal": detail_total,
        "detailPercent": detail_percent,
        "detailMessage": detail_message,
        "module": module_message
    });
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = app2.emit("process-progress", payload);
    });
}

#[tauri::command]
async fn process_images(app: tauri::AppHandle, input_paths: Vec<String>, pipelines: Vec<Pipeline>) -> ProcessResult {
    CANCEL.store(false, Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(move || {
        clear_rng_seed();
        for pl in &pipelines {
            if let Some(seed_op) = pl.recipe.iter().find(|op| op.id == "seed") {
                let v = match seed_op.args.get("value") {
                    Some(Value::Number(n)) => n.as_i64().unwrap_or(42),
                    Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(42),
                    _ => 42,
                };
                set_rng_seed(v as u64);
                break;
            }
        }
        let dir = work_dir();
        if let Err(e) = fs::create_dir_all(&dir) { clear_rng_seed(); return err(e.to_string()); }

        let missing: Vec<String> = input_paths.iter().filter(|p| !Path::new(p).exists()).cloned().collect();
        if !missing.is_empty() { return err(format!("File not found: {}", missing.join(", "))); }

        // Keep only current inputs; remove previous outputs/intermediates
        cleanup_work_dir(&input_paths);

        let total = input_paths.len().max(1);
        emit_progress(&app, 0, total, "Starting", 0, 0, "", "");

        let has_animate = pipelines.iter().any(|p| p.recipe.iter().any(|op| op.id == "animate"));
        if has_animate && input_paths.len() > 1 {
            let animate_pipeline = pipelines.iter().find(|p| p.recipe.iter().any(|op| op.id == "animate"));
            let animate_op = animate_pipeline.and_then(|p| p.recipe.iter().find(|op| op.id == "animate"));
            let delay = animate_op.and_then(|op| op.args.get("delay")).and_then(|v| v.as_i64()).unwrap_or(10);
            let infinite = animate_op.and_then(|op| op.args.get("infinite")).and_then(|v| v.as_str()).unwrap_or("true") == "true";
            let loop_arg = if infinite { "0" } else { "1" };

            emit_progress(&app, 0, 2, "Creating animation", 0, 0, "", "");
            let output_path = dir.join(format!("output-{}.gif", uid()));
            let mut args: Vec<String> = vec!["-delay".into(), delay.to_string(), "-loop".into(), loop_arg.into()];
            for p in &input_paths { args.push(p.clone()); }
            args.push(output_path.to_string_lossy().to_string());
            if let Err(e) = run_magick(&args) { return err(e); }

            let final_pipelines: Vec<Pipeline> = pipelines.into_iter().filter(|p| !p.recipe.iter().any(|op| op.id == "animate")).collect();
            if !final_pipelines.is_empty() {
                emit_progress(&app, 1, 2, "Processing animation frames", 0, 0, "", "");
                let app_progress = app.clone();
                let cb = move |d: usize, t: usize, msg: &str, module: &str| {
                    emit_progress(&app_progress, 1, 2, "Processing animation frames", d, t, msg, module);
                };
                if let Err(e) = process_gif_animated(&output_path.to_string_lossy(), &final_pipelines, &output_path.to_string_lossy(), &dir, &cb) {
                    return err(e);
                }
            }
            emit_progress(&app, 2, 2, "Done", 1, 1, "Done", "");
            return ProcessResult { success: true, output: Some(output_path.to_string_lossy().to_string()), outputs: None, error: None };
        }

        let mut outputs: Vec<String> = Vec::new();
        let mut errors: Vec<String> = Vec::new();
        for (index, path) in input_paths.iter().enumerate() {
            if CANCEL.load(Ordering::Relaxed) {
                return err("Cancelled");
            }
            let img_msg = format!("Processing image {}/{}", index + 1, total);
            emit_progress(&app, index, total, &img_msg, 0, 0, "", "");
            let is_gif_input = is_gif(path);
            let last_recipe = pipelines.last().map(|p| p.recipe.as_slice()).unwrap_or(&[]);
            let last_has_quality = has_quality(last_recipe);
            let explicit_format = format_arg(last_recipe);
            let final_ext = if is_gif_input && explicit_format.is_none() {
                "gif".to_string()
            } else {
                explicit_format.clone().unwrap_or_else(|| if last_has_quality { "jpg".into() } else if is_gif_input { "gif".into() } else { "png".into() })
            };
            let output_path = dir.join(format!("output-{}-{}.{}", uid(), index, final_ext));
            let output_str = output_path.to_string_lossy().to_string();

            let app_progress = app.clone();
            let img_msg2 = img_msg.clone();
            let cb = move |d: usize, t: usize, msg: &str, module: &str| {
                emit_progress(&app_progress, index, total, &img_msg2, d, t, msg, module);
            };

            let result = if is_gif_input {
                if final_ext == "gif" {
                    process_gif_animated(path, &pipelines, &output_str, &dir, &cb)
                } else {
                    let first_frame = format!("{}[0]", path);
                    apply_pipelines(&first_frame, &pipelines, &output_str, &final_ext, &dir, &cb)
                }
            } else {
                apply_pipelines(path, &pipelines, &output_str, &final_ext, &dir, &cb)
            };

            match result {
                Ok(out) => outputs.push(out),
                Err(e) => errors.push(e),
            }
            emit_progress(&app, index + 1, total, &format!("Processing image {}/{}", index + 1, total), 1, 1, "", "");
        }

        if !errors.is_empty() {
            return ProcessResult { success: false, output: None, outputs: Some(outputs), error: Some(errors.join(", ")) };
        }
        emit_progress(&app, total, total, "Done", 1, 1, "Done", "");
        if input_paths.len() == 1 {
            return ProcessResult { success: true, output: outputs.into_iter().next(), outputs: None, error: None };
        }
        ProcessResult { success: true, output: None, outputs: Some(outputs), error: None }
    }).await.unwrap_or_else(|e| err(format!("Task failed: {}", e)))
}


#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    cleanup_work_dir(&[]);
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_operations,
            list_pipelines,
            read_pipeline,
            upload_image,
            process_images,
            set_thread_limit,
            get_thread_limit,
            get_max_threads,
            open_file,
            save_output_as,
            save_pipelines_file,
            load_pipelines_file,
            read_image_bytes,
            play_beep,
            send_notification,
            cancel_processing
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
