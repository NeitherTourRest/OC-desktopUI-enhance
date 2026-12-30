const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif"]
const MAX_IMAGE_BYTES = 12 * 1024 * 1024
const MAX_LISTED_IMAGES = 200
const PICK_TIMEOUT_SECONDS = 900

const CHECK_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$result = [ordered]@{ ok = $false; code = 'error'; message = ''; images = @() }
try {
  $dir = [string]$env:ANIME_UI_DIR
  if ([string]::IsNullOrWhiteSpace($dir) -or -not (Test-Path -LiteralPath $dir -PathType Container)) {
    $result.code = 'missing'
    $result.message = 'directory does not exist or is not a folder'
  } else {
    $result.ok = $true
    $result.code = 'ok'
    $list = @()
    foreach ($item in @(Get-ChildItem -LiteralPath $dir -File -ErrorAction Stop)) {
      if ($item.Extension -match '^\\.(png|jpe?g|webp|gif)$') {
        $list += [ordered]@{ name = [string]$item.Name; path = [string]$item.FullName; size = [int64]$item.Length }
      }
    }
    $result.images = @($list | Sort-Object { $_.name } | Select-Object -First ${MAX_LISTED_IMAGES})
  }
} catch {
  $result.code = 'error'
  $result.message = [string]$_.Exception.Message
}
[Console]::Out.Write((ConvertTo-Json -InputObject $result -Compress -Depth 5))
`

const PICK_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$result = [ordered]@{ ok = $false; code = 'cancelled'; message = ''; path = '' }
try {
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.Title = [string]$env:ANIME_UI_TITLE
  $dialog.InitialDirectory = [string]$env:ANIME_UI_DIR
  $dialog.Filter = 'Images|*.png;*.jpg;*.jpeg;*.webp;*.gif'
  $dialog.Multiselect = $false
  $dialog.CheckFileExists = $true
  $dialog.RestoreDirectory = $true
  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    $result.ok = $true
    $result.code = 'picked'
    $result.path = [string]$dialog.FileName
  }
} catch {
  $result.code = 'error'
  $result.message = [string]$_.Exception.Message
}
[Console]::Out.Write((ConvertTo-Json -InputObject $result -Compress))
`

const COPY_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$result = [ordered]@{ ok = $false; code = 'error'; message = '' }
try {
  $src = [string]$env:ANIME_UI_SRC
  $dst = [string]$env:ANIME_UI_DST
  $max = [int64]$env:ANIME_UI_MAX
  $info = Get-Item -LiteralPath $src -ErrorAction Stop
  if ($info.PSIsContainer) {
    $result.code = 'type'
    $result.message = 'not a file'
  } elseif ($info.Length -gt $max) {
    $result.code = 'size'
    $result.message = 'file is too large'
  } else {
    Copy-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop
    $result.ok = $true
    $result.code = 'ok'
  }
} catch {
  $result.code = 'error'
  $result.message = [string]$_.Exception.Message
}
[Console]::Out.Write((ConvertTo-Json -InputObject $result -Compress))
`

const POSIX_CHECK_SCRIPT = `
if [ -d "$ANIME_UI_DIR" ]; then
  printf '{"ok":true,"code":"ok","message":"","images":[]}'
else
  printf '{"ok":false,"code":"missing","message":"directory does not exist or is not a folder","images":[]}'
fi
`

const POSIX_COPY_SCRIPT = `
if [ ! -f "$ANIME_UI_SRC" ]; then
  printf '{"ok":false,"code":"missing","message":"not a file"}'
  exit 0
fi
size=$(wc -c < "$ANIME_UI_SRC" 2>/dev/null)
if [ -z "$size" ]; then
  printf '{"ok":false,"code":"error","message":"cannot read file"}'
  exit 0
fi
if [ "$size" -gt "$ANIME_UI_MAX" ]; then
  printf '{"ok":false,"code":"size","message":"file is too large"}'
  exit 0
fi
if cp "$ANIME_UI_SRC" "$ANIME_UI_DST" 2>/dev/null; then
  printf '{"ok":true,"code":"ok","message":""}'
else
  printf '{"ok":false,"code":"error","message":"copy failed"}'
fi
`

const MAC_PICK_SCRIPT = `
on run argv
  set d to item 1 of argv
  try
    set f to choose file with prompt "Select background image" default location (POSIX file d as alias)
    return POSIX path of f
  on error number -128
    return ""
  end try
end run
`

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function stripQuotes(value) {
  let raw = String(value === undefined || value === null ? "" : value).trim()
  if (raw.length >= 2) {
    const first = raw[0]
    const last = raw[raw.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) raw = raw.slice(1, -1).trim()
  }
  return raw
}

function normalizeDirectory(value) {
  const raw = stripQuotes(value)
  if (!raw) return ""
  if (/^[A-Za-z]:$/.test(raw)) return `${raw}\\`
  if (/^[A-Za-z]:[\\/]+$/.test(raw)) return `${raw.slice(0, 2)}\\`
  if (raw === "/") return "/"
  if (/^\\+$/.test(raw)) return "\\"
  return raw.replace(/[\\/]+$/, "")
}

function isAbsoluteDirectory(value) {
  const dir = normalizeDirectory(value)
  if (!dir || /[\0\r\n]/.test(dir)) return false
  if (/^[A-Za-z]:[\\/]/.test(dir)) return true
  if (/^\\\\[^\\/]+[\\/][^\\/]+/.test(dir)) return true
  return dir.startsWith("/")
}

function isImageName(name) {
  const clean = String(name || "").toLowerCase().split(/[?#]/)[0]
  const dot = clean.lastIndexOf(".")
  return dot >= 0 && IMAGE_EXTENSIONS.includes(clean.slice(dot + 1))
}

function imageEntries(entries) {
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && !entry.isDir && isImageName(entry.name || entry.path))
    .map((entry) => ({
      name: String(entry.name || String(entry.path || "").split(/[\\/]/).pop()),
      path: String(entry.path || entry.name),
      size: Number(entry.size) || 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function utf16leBase64(text) {
  const source = String(text || "")
  const bytes = []
  for (let i = 0; i < source.length; i += 1) {
    const code = source.charCodeAt(i)
    bytes.push(code & 255, (code >>> 8) & 255)
  }
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0
    out += BASE64[b0 >> 2]
    out += BASE64[((b0 & 3) << 4) | (b1 >> 4)]
    out += i + 1 < bytes.length ? BASE64[((b1 & 15) << 2) | (b2 >> 6)] : "="
    out += i + 2 < bytes.length ? BASE64[b2 & 63] : "="
  }
  return out
}

function powershellArgs(script) {
  return ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", utf16leBase64(script)]
}

function parseJson(stdout) {
  const text = String(stdout || "").replace(/^\uFEFF/, "").trim()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    // Fall through to tolerate stray host output around the JSON object.
  }
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1))
    } catch {
      return null
    }
  }
  return null
}

function create(deps = {}) {
  const Process = deps.Process
  const App = deps.App
  const maxBytes = Number(deps.maxBytes) > 0 ? Number(deps.maxBytes) : MAX_IMAGE_BYTES
  const explicitPlatform = deps.platform
  let tempSeq = 0

  function currentPlatform() {
    if (explicitPlatform) return String(explicitPlatform).toLowerCase()
    if (!App) return ""
    if (typeof App.Platform === "function") {
      try {
        return String(App.Platform() || "").toLowerCase()
      } catch {
        return ""
      }
    }
    // The real host exposes App.Platform as a string value ("windows" | "macos" | "linux" | "web").
    return String(App.Platform || "").toLowerCase()
  }

  function platformKind() {
    const platform = currentPlatform()
    if (platform.startsWith("win")) return "windows"
    if (platform === "macos" || platform === "darwin") return "macos"
    if (platform === "linux") return "linux"
    return "unsupported"
  }

  function failureMessage(out) {
    if (!out) return ""
    if (out.unavailable) return "当前窗口不支持访问本地目录（缺少 Process 权限）"
    if (out.error) return String(out.error)
    if (out.timedOut) return "操作超时"
    const stderr = String(out.stderr || "").trim()
    if (stderr) return stderr.slice(0, 300)
    return ""
  }

  async function run(spec) {
    if (!Process || typeof Process.RunAsync !== "function") return { unavailable: true, ok: false }
    try {
      return await Process.RunAsync(spec)
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error), stdout: "", stderr: "" }
    }
  }

  function interpret(out) {
    const parsed = parseJson(out && out.stdout)
    return parsed && typeof parsed === "object" ? parsed : null
  }

  async function check(dirValue) {
    const dir = normalizeDirectory(dirValue)
    if (!dir) return { ok: false, code: "unset", images: [], message: "必须填写背景图基地址" }
    if (!isAbsoluteDirectory(dir)) {
      return { ok: false, code: "relative", images: [], message: "背景图基地址必须是绝对目录路径" }
    }
    const kind = platformKind()
    if (kind === "windows") {
      const out = await run({
        program: "powershell.exe",
        args: powershellArgs(CHECK_SCRIPT),
        env: { ANIME_UI_DIR: dir },
        timeout: 20,
      })
      const parsed = interpret(out)
      if (!parsed) {
        return { ok: false, code: "error", images: [], message: failureMessage(out) || "无法检查背景图基地址" }
      }
      return {
        ok: parsed.ok === true,
        code: String(parsed.code || (parsed.ok === true ? "ok" : "error")),
        images: imageEntries(parsed.images),
        message: String(parsed.message || ""),
      }
    }
    if (kind === "macos" || kind === "linux") {
      const out = await run({
        program: "/bin/sh",
        args: ["-c", POSIX_CHECK_SCRIPT],
        env: { ANIME_UI_DIR: dir },
        timeout: 10,
      })
      const parsed = interpret(out)
      if (!parsed) {
        return { ok: false, code: "error", images: [], message: failureMessage(out) || "无法检查背景图基地址" }
      }
      return {
        ok: parsed.ok === true,
        code: String(parsed.code || (parsed.ok === true ? "ok" : "error")),
        images: imageEntries(parsed.images),
        message: String(parsed.message || ""),
      }
    }
    return { ok: false, code: "unsupported", images: [], message: "当前系统不支持访问本地目录" }
  }

  async function pick(dirValue) {
    const dir = normalizeDirectory(dirValue)
    if (!isAbsoluteDirectory(dir)) {
      return { ok: false, code: "relative", path: "", message: "背景图基地址必须是绝对目录路径" }
    }
    const kind = platformKind()
    if (kind === "windows") {
      const out = await run({
        program: "powershell.exe",
        args: powershellArgs(PICK_SCRIPT),
        env: { ANIME_UI_DIR: dir, ANIME_UI_TITLE: "选择背景图片" },
        timeout: PICK_TIMEOUT_SECONDS,
      })
      const parsed = interpret(out)
      if (!parsed) {
        return {
          ok: false,
          code: out && out.unavailable ? "unsupported" : "error",
          path: "",
          message: failureMessage(out) || "无法打开文件选择器",
        }
      }
      if (parsed.ok === true && typeof parsed.path === "string" && parsed.path) {
        return { ok: true, code: "picked", path: parsed.path }
      }
      if (parsed.code === "cancelled") return { ok: false, code: "cancelled", path: "" }
      return {
        ok: false,
        code: parsed.code === "error" ? "error" : String(parsed.code || "error"),
        path: "",
        message: String(parsed.message || ""),
      }
    }
    if (kind === "macos") {
      const out = await run({
        program: "osascript",
        args: ["-e", MAC_PICK_SCRIPT, dir],
        timeout: PICK_TIMEOUT_SECONDS,
      })
      if (out && out.unavailable) return { ok: false, code: "unsupported", path: "", message: failureMessage(out) }
      if (out && out.ok) {
        const picked = String(out.stdout || "").trim()
        if (picked) return { ok: true, code: "picked", path: picked }
        return { ok: false, code: "cancelled", path: "" }
      }
      return { ok: false, code: "error", path: "", message: failureMessage(out) || "无法打开文件选择器" }
    }
    if (kind === "linux") {
      const out = await run({
        program: "zenity",
        args: [
          "--file-selection",
          "--title=选择背景图片",
          `--filename=${dir.replace(/[\\/]+$/, "")}/`,
          "--file-filter=Images | *.png *.jpg *.jpeg *.webp *.gif",
        ],
        timeout: PICK_TIMEOUT_SECONDS,
      })
      if (out && out.unavailable) return { ok: false, code: "unsupported", path: "", message: failureMessage(out) }
      if (out && out.ok) {
        const picked = String(out.stdout || "").trim()
        if (picked) return { ok: true, code: "picked", path: picked }
        return { ok: false, code: "cancelled", path: "" }
      }
      if (out && typeof out.code === "number" && out.code === 1) return { ok: false, code: "cancelled", path: "" }
      return { ok: false, code: "error", path: "", message: failureMessage(out) || "无法打开文件选择器" }
    }
    return { ok: false, code: "unsupported", path: "", message: "当前系统不支持访问本地目录" }
  }

  async function readImageBytes(pathValue) {
    const file = stripQuotes(pathValue)
    if (!file || !isAbsoluteDirectory(file)) return null
    if (!App || typeof App.ReadDataBytesAsync !== "function" || typeof App.DeleteDataFileAsync !== "function" || typeof App.TempDir !== "function") {
      return null
    }
    const kind = platformKind()
    if (kind === "unsupported") return null
    let tempDir
    try {
      tempDir = App.TempDir()
    } catch {
      tempDir = ""
    }
    if (typeof tempDir !== "string" || !tempDir) return null
    tempSeq += 1
    const rel = `pick-${Date.now()}-${tempSeq}.bin`
    const sep = kind === "windows" ? "\\" : "/"
    const dst = `${tempDir.replace(/[\\/]+$/, "")}${sep}${rel}`

    let out
    if (kind === "windows") {
      out = await run({
        program: "powershell.exe",
        args: powershellArgs(COPY_SCRIPT),
        env: { ANIME_UI_SRC: file, ANIME_UI_DST: dst, ANIME_UI_MAX: String(maxBytes) },
        timeout: 30,
      })
    } else {
      out = await run({
        program: "/bin/sh",
        args: ["-c", POSIX_COPY_SCRIPT],
        env: { ANIME_UI_SRC: file, ANIME_UI_DST: dst, ANIME_UI_MAX: String(maxBytes) },
        timeout: 30,
      })
    }
    const copied = interpret(out)
    if (!copied) return null
    if (copied.code === "size") return { tooLarge: true }
    if (copied.ok !== true) return null

    try {
      const bytes = await App.ReadDataBytesAsync(rel, { temp: true })
      if (!bytes || typeof bytes.length !== "number" || bytes.length === 0) return null
      if (bytes.length > maxBytes) return { tooLarge: true }
      return bytes
    } catch {
      return null
    } finally {
      try {
        await App.DeleteDataFileAsync(rel, { temp: true })
      } catch {
        // Best-effort cleanup of the temporary copy.
      }
    }
  }

  return { check, list: check, pick, readImageBytes, platformKind }
}

module.exports = {
  IMAGE_EXTENSIONS,
  MAX_IMAGE_BYTES,
  MAX_LISTED_IMAGES,
  normalizeDirectory,
  isAbsoluteDirectory,
  isImageName,
  imageEntries,
  utf16leBase64,
  powershellArgs,
  parseJson,
  create,
}
