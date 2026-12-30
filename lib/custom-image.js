const storage = require("./storage")
const settings = require("./settings")
const filters = require("./filters")
const autoFilter = require("./auto-filter")
const backgroundDirectory = require("./background-directory")

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif"]
// Max bytes read into the plugin VM for display/save; stays far below the 64 MiB VM heap limit.
const MAX_CUSTOM_BYTES = 12 * 1024 * 1024

function hasImageExtension(path) {
  if (typeof path !== "string" || !path.trim()) return false
  const clean = path.trim().toLowerCase().split(/[?#]/)[0]
  const dot = clean.lastIndexOf(".")
  if (dot < 0) return false
  return IMAGE_EXTENSIONS.includes(clean.slice(dot + 1))
}

async function waitForImage(Images, image, options = {}) {
  if (image === null || image === undefined || !Images || typeof Images.State !== "function") {
    return { ok: false, status: "missing", error: "invalid image handle" }
  }
  const now = options.now || (() => Date.now())
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : 10000
  const delaySeconds = Number.isFinite(Number(options.delaySeconds)) ? Number(options.delaySeconds) : 0.06
  const waitSeconds = options.waitSeconds || ((s) => {
    if (typeof task !== "undefined" && task.wait) return task.wait(s)
    return new Promise((resolve) => setTimeout(resolve, s * 1000))
  })

  const start = now()
  for (;;) {
    let state
    try {
      state = Images.State(image)
    } catch (err) {
      return { ok: false, status: "failed", error: String((err && err.message) || err) }
    }
    const status = (state && state.status) || "failed"
    if (status === "loaded") return { ok: true, status }
    if (status === "failed") return { ok: false, status, error: (state && state.error) || "image decode failed" }
    if (now() - start >= timeoutMs) return { ok: false, status, error: "image decode timed out" }
    await waitSeconds(delaySeconds)
  }
}

function defaultSetTimer(seconds, cb) {
  if (typeof task !== "undefined" && task.delay) return task.delay(seconds, cb)
  return setTimeout(cb, seconds * 1000)
}

function defaultClearTimer(handle) {
  if (handle === null || handle === undefined) return
  if (typeof task !== "undefined" && task.cancel) task.cancel(handle)
  else if (typeof handle.cancel === "function") handle.cancel()
  else clearTimeout(handle)
}

function withDeadline(promise, seconds, fallbackValue, setTimerFn, clearTimerFn) {
  const schedule = setTimerFn || defaultSetTimer
  const unschedule = clearTimerFn || defaultClearTimer
  return new Promise((resolve) => {
    let done = false
    let handle
    const finish = (value) => {
      if (done) return
      done = true
      unschedule(handle)
      resolve(value)
    }
    handle = schedule(seconds, () => finish(fallbackValue))
    Promise.resolve(promise).then((value) => finish(value), () => finish(fallbackValue))
  })
}

function releaseHandle(Images, handle) {
  if (handle !== null && handle !== undefined && Images && typeof Images.Release === "function") {
    try {
      Images.Release(handle)
    } catch {
      // Best-effort cleanup of unused handles.
    }
  }
}

function create(deps) {
  const { Images, App, Workspace, System, Toast, background, getSettings, applySettings } = deps
  const waitSeconds = deps.waitSeconds
  const now = deps.now || (() => Date.now())
  const timeoutMs = deps.timeoutMs || 10000
  const delaySeconds = deps.delaySeconds || 0.06
  const scheduleTimer = deps.scheduleTimer || defaultSetTimer
  const clearTimer = deps.clearTimer || defaultClearTimer
  const readTimeoutSeconds = deps.readTimeoutSeconds || 6
  const clipboardTimeoutSeconds = deps.clipboardTimeoutSeconds || 8

  let seq = 0
  let currentHandle
  let savedHandle
  let analysis = 0
  let picker = 0
  let fileMutation = Promise.resolve()
  let disposed = false

  // Returns { filter, fallback } and never holds large pixel buffers longer than needed.
  async function computeFilterSelection(bytes) {
    if (!bytes || disposed) return null
    if (bytes.length > autoFilter.MAX_DECODE_BYTES) {
      return { filter: filters.patchFor("soft"), fallback: true }
    }
    try {
      const work = autoFilter.computeFilterFromBytes(bytes)
      const patch = await withDeadline(work, 12, null, scheduleTimer, clearTimer)
      return patch ? { filter: patch, fallback: false } : { filter: filters.patchFor("soft"), fallback: true }
    } catch {
      return { filter: filters.patchFor("soft"), fallback: true }
    }
  }

  function notify(title, description) {
    if (Toast && typeof Toast.Show === "function") Toast.Show({ title, description, duration: 4 })
  }

  function isCurrent(requestSeq) {
    return !disposed && requestSeq === seq
  }

  function waitReady(handle) {
    return waitForImage(Images, handle, { waitSeconds, now, timeoutMs, delaySeconds })
  }

  function promoteLoadedHandle(handle, saved = false) {
    background.setCustomImage(handle)
    currentHandle = handle
    savedHandle = saved ? handle : undefined
  }

  function cancelPending() {
    seq += 1
    analysis += 1
  }

  function mutateSaved(request, operation) {
    const run = () => {
      if (!isCurrent(request)) return false
      // The file may change before the new image is ready to be promoted.
      savedHandle = undefined
      return operation()
    }
    const next = fileMutation.then(run, run)
    fileMutation = next
    return next
  }

  function filterJob(request) {
    const token = ++analysis
    const before = getSettings()
    const handle = currentHandle
    return () => {
      const latest = getSettings()
      return token === analysis && isCurrent(request) && handle === currentHandle &&
        handle === savedHandle && latest.background === "custom" &&
        autoFilter.FILTERS.every((key) => latest[key] === before[key])
    }
  }

  function decodeHandle(bytes) {
    try {
      return Images.FromEncoded(bytes)
    } catch {
      return undefined
    }
  }

  async function readWorkspaceBytes(path) {
    if (!Workspace || typeof Workspace.ReadBytesAsync !== "function") return null
    try {
      const bytes = await withDeadline(
        Workspace.ReadBytesAsync(path),
        readTimeoutSeconds,
        null,
        scheduleTimer,
        clearTimer,
      )
      if (!bytes || typeof bytes.length !== "number" || bytes.length === 0) return null
      if (bytes.length > MAX_CUSTOM_BYTES) return { tooLarge: true }
      return bytes
    } catch {
      return null
    }
  }

  async function loadPath(path) {
    if (!isCurrent(seq)) return { ok: false, reason: "disposed" }
    if (typeof path !== "string" || !path.trim()) return { ok: false, reason: "empty" }
    const file = path.trim()
    if (!hasImageExtension(file)) {
      notify("Anime UI 请选择图片文件", "支持 PNG、JPG、WebP、GIF 格式")
      return { ok: false, reason: "type" }
    }

    const mySeq = ++seq
    const absolute = backgroundDirectory.isAbsoluteDirectory(file)
    const readResult = absolute && typeof deps.readAbsoluteBytes === "function"
      ? await deps.readAbsoluteBytes(file)
      : await readWorkspaceBytes(file)
    if (!isCurrent(mySeq)) return { ok: false, reason: "superseded" }

    if (readResult && readResult.tooLarge) {
      notify("Anime UI 图片文件过大", "为保持窗口流畅，直接读文件限 12 MB 以内；超大图片可先压缩再试，或复制后用剪贴板")
      return { ok: false, reason: "size" }
    }
    if (!readResult) {
      notify(
        "Anime UI 无法读取这张图片",
        absolute
          ? "请确认图片存在、不超过 12 MB，并在 Anime UI 设置里填写有效的背景图基地址"
          : "当前项目目录内的图片读取失败；请确认文件存在，或在 Anime UI 设置里检查背景图基地址",
      )
      return { ok: false, reason: "unreadable" }
    }

    if (!Images || typeof Images.FromEncoded !== "function") {
      return { ok: false, reason: "unsupported" }
    }
    const handle = decodeHandle(readResult)
    if (handle === null || handle === undefined) {
      notify("Anime UI 图片格式不受支持", "已保留当前背景")
      return { ok: false, reason: "decode" }
    }

    const res = await waitReady(handle)
    if (!isCurrent(mySeq)) {
      releaseHandle(Images, handle)
      return { ok: false, reason: "superseded" }
    }
    if (!res.ok) {
      releaseHandle(Images, handle)
      notify("Anime UI 图片解码失败", "已保留当前背景，请换一张图片重试")
      return { ok: false, reason: "decode", error: res.error }
    }

    const saved = await mutateSaved(mySeq, () => storage.saveCustomImage(App, readResult))
    if (!isCurrent(mySeq)) {
      releaseHandle(Images, handle)
      return { ok: false, reason: "superseded" }
    }

    promoteLoadedHandle(handle, saved)
    applySettings(settings.mergePatch(getSettings(), { background: "custom" }))
    if (deps.onImageChanged) deps.onImageChanged()
    notify("Anime UI 已更换自定义背景", saved ? file.replace(/\\/g, "/").split("/").pop() : "保存失败，此图片仅在当前会话有效")

    return { ok: true, source: "file", path: file }
  }

  async function dropImage(event) {
    const paths = event && Array.isArray(event.paths) ? event.paths : []
    const imagePath = paths.find((p) => hasImageExtension(p))
    if (!imagePath) {
      if (paths.length > 0) notify("Anime UI 请拖入图片文件", "支持 PNG、JPG、WebP、GIF 格式")
      return { ok: false, reason: paths.length ? "type" : "empty" }
    }
    return loadPath(imagePath)
  }

  async function pickImage() {
    if (disposed) return { ok: false, reason: "disposed" }
    if (!Workspace || typeof Workspace.PickFileAsync !== "function") {
      notify("Anime UI 当前窗口不支持文件选择器", "请使用拖放或剪贴板图片")
      return { ok: false, reason: "unsupported" }
    }
    let chosen
    const request = seq
    const ticket = ++picker
    try {
      chosen = await Workspace.PickFileAsync({
        title: "选择背景图片",
        extensions: IMAGE_EXTENSIONS,
        multiple: false,
      })
    } catch {
      notify("Anime UI 文件选择被取消或失败", "也可以把图片拖进卡片，或复制后用剪贴板")
      return { ok: false, reason: "error" }
    }
    if (!Array.isArray(chosen) || !chosen.length || typeof chosen[0] !== "string") {
      return { ok: false, reason: "cancelled" }
    }
    if (picker !== ticket || !isCurrent(request)) return { ok: false, reason: "superseded" }
    return loadPath(chosen[0])
  }

  async function pickImageAt(dir) {
    if (disposed) return { ok: false, reason: "disposed" }
    if (typeof deps.pickFileAt !== "function") return pickImage()
    const request = seq
    const ticket = ++picker
    let picked
    try {
      picked = await deps.pickFileAt(dir)
    } catch {
      notify("Anime UI 文件选择被取消或失败", "请检查背景图基地址是否存在，或把图片拖进卡片")
      return { ok: false, reason: "error" }
    }
    if (!picked || picked.ok !== true) {
      const code = picked && picked.code ? String(picked.code) : "cancelled"
      if (code === "cancelled") return { ok: false, reason: "cancelled" }
      if (code === "unsupported") {
        notify("Anime UI 当前窗口无法打开基地址目录", (picked && picked.message) || "请确认插件拥有 Process 权限")
      } else {
        notify("Anime UI 无法打开背景图基地址", (picked && picked.message) || "请确认该目录存在且可访问")
      }
      return { ok: false, reason: code }
    }
    if (picker !== ticket || !isCurrent(request)) return { ok: false, reason: "superseded" }
    return loadPath(picked.path)
  }

  async function pasteImage() {
    if (disposed) return { ok: false, reason: "disposed" }
    const mySeq = ++seq
    let result
    try {
      if (!System || typeof System.ClipboardImageAsync !== "function") throw new Error("Clipboard images unsupported")
      result = await withDeadline(
        System.ClipboardImageAsync(),
        clipboardTimeoutSeconds,
        null,
        scheduleTimer,
        clearTimer,
      )
    } catch {
      notify("Anime UI 没有读到剪贴板图片", "请确认已复制图片并允许剪贴板权限，或把图片拖进卡片")
      return { ok: false, reason: "clipboard" }
    }
    const handle = result && result.image !== null && result.image !== undefined ? result.image : null
    if (!isCurrent(mySeq)) {
      releaseHandle(Images, handle)
      return { ok: false, reason: "superseded" }
    }
    if (handle === null) {
      notify("剪贴板里没有图片", "先复制一张图片再点粘贴，或选择当前项目目录里的图片文件")
      return { ok: false, reason: "empty" }
    }

    const res = await waitReady(handle)
    if (!isCurrent(mySeq)) {
      releaseHandle(Images, handle)
      return { ok: false, reason: "superseded" }
    }
    if (!res.ok) {
      releaseHandle(Images, handle)
      notify("Anime UI 剪贴板图片解码失败", "已保留当前背景")
      return { ok: false, reason: "decode", error: res.error }
    }

    // Clipboard images live for this session; remove any older persisted file bytes so the
    // next launch never resurrects an image the user already replaced.
    await mutateSaved(mySeq, () => storage.clearCustomImage(App))
    if (!isCurrent(mySeq)) {
      releaseHandle(Images, handle)
      return { ok: false, reason: "superseded" }
    }

    promoteLoadedHandle(handle)
    applySettings({ ...getSettings(), background: "custom" })
    if (deps.onImageChanged) deps.onImageChanged()
    notify("Anime UI 已使用剪贴板图片", "当前窗口立即生效；重启后如需保留请使用图片文件")
    return { ok: true, source: "clipboard" }
  }

  async function reconcileMissingCustom() {
    const current = getSettings()
    if (current.background === "custom") {
      applySettings({ ...current, background: current.preset })
    }
  }

  async function restoreSaved() {
    const request = seq
    const bytes = await withDeadline(storage.readCustomBytes(App), readTimeoutSeconds, null, scheduleTimer, clearTimer)
    if (!isCurrent(request)) return { ok: false, reason: disposed ? "disposed" : "superseded" }
    if (!bytes || !Images || typeof Images.FromEncoded !== "function") {
      await reconcileMissingCustom()
      return { ok: false, reason: "missing" }
    }
    if (bytes.length > MAX_CUSTOM_BYTES) return { ok: false, reason: "size" }
    const handle = decodeHandle(bytes)
    if (handle === null || handle === undefined) {
      await reconcileMissingCustom()
      return { ok: false, reason: "decode" }
    }
    const res = await waitReady(handle)
    if (!isCurrent(request)) {
      releaseHandle(Images, handle)
      return { ok: false, reason: disposed ? "disposed" : "superseded" }
    }
    if (!res.ok) {
      releaseHandle(Images, handle)
      await reconcileMissingCustom()
      return { ok: false, reason: "decode", error: res.error }
    }

    promoteLoadedHandle(handle, true)
    const current = getSettings()
    background.apply(current)
    if (deps.onImageChanged) deps.onImageChanged()
    return { ok: true }
  }

  function canAnalyze() {
    return !disposed && savedHandle !== undefined && getSettings().background === "custom"
  }

  async function recomputeAutoFilter() {
    if (!canAnalyze()) {
      notify("Anime UI 没有可分析的文件图片", "自动适配滤镜针对文件图片；剪贴板临时图片可用滤镜预设按钮一键调节")
      return { ok: false, reason: "no-bytes" }
    }
    const valid = filterJob(seq)
    const bytes = await withDeadline(storage.readCustomBytes(App), readTimeoutSeconds, null, scheduleTimer, clearTimer)
    if (!bytes || !valid()) return { ok: false, reason: "aborted" }
    const sel = await computeFilterSelection(bytes)
    if (!sel || !valid()) {
      return { ok: false, reason: "aborted" }
    }
    applySettings(settings.mergePatch(getSettings(), sel.filter))
    if (sel.fallback) {
      notify("Anime UI 已套用柔和滤镜兜底", "图片较大或为非 JPG/PNG 格式，未做像素统计，已用安全滤镜兜底")
    } else {
      notify("Anime UI 已按当前背景自动调好滤镜", `暗度 ${sel.filter.dim} · 亮度 ${sel.filter.brightness} · 柔焦 ${sel.filter.blur}`)
    }
    return { ok: true, filter: sel.filter, fallback: sel.fallback }
  }

  function currentImage() {
    return currentHandle
  }

  function dispose() {
    disposed = true
    cancelPending()
  }

  return {
    dropImage,
    loadPath,
    pickImage,
    pickImageAt,
    pasteImage,
    restoreSaved,
    recomputeAutoFilter,
    canAnalyze,
    currentImage,
    cancelPending,
    dispose,
  }
}

module.exports = { IMAGE_EXTENSIONS, MAX_CUSTOM_BYTES, hasImageExtension, waitForImage, withDeadline, create }
