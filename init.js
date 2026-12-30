const plugin = require("@opencode/plugin")
const settings = require("./lib/settings")
const presets = require("./lib/presets")
const filters = require("./lib/filters")
const framing = require("./lib/framing")
const background = require("./lib/background")
const particles = require("./lib/particles")
const effects = require("./lib/effects")
const mascot = require("./lib/mascot")
const mascotConfig = require("./lib/mascot-config")
const storage = require("./lib/storage")
const customImage = require("./lib/custom-image")
const backgroundDirectory = require("./lib/background-directory")
const settingsPage = require("./lib/settings-page")
const commands = require("./lib/commands")
const controller = require("./lib/controller")

const TICK_SECONDS = 1 / 20

module.exports = plugin.defineWindow((ctx) => {
  const Store = ctx.GetService("Store")
  const App = ctx.GetService("App")
  const Images = ctx.GetService("Images")
  const System = ctx.GetService("System")
  const Workspace = ctx.GetService("Workspace")
  const Toast = ctx.GetService("Toast")
  const Layout = ctx.GetService("Layout")
  const Process = ctx.GetService("Process")
  const Composer = ctx.GetService("Composer")

  const storedSettings = Store.Value("settings", settings.defaults())
  const initial = storage.load(Store, App, settings.defaults())
  let windowVisible = true
  let moodIndex = 0
  let mascotHandle
  let timer = null

  const layer = background.create(ctx, initial)

  const changed = ctx.CreateSignal()
  const frame = ctx.CreateSignal()
  const state = controller.create(initial, {
    persist: (value) => storedSettings.Set(value),
    render(value, committed) {
      layer.apply(value)
      if (!committed) return
      ensureParticles(particleState.width, particleState.height)
      startTimer()
      changed.Fire()
      frame.Fire()
    },
  })
  const current = state.current
  const directoryEditor = typeof ctx.CreateEditor === "function" ? ctx.CreateEditor(initial.backgroundDir || "") : undefined
  const directory = backgroundDirectory.create({ Process, App })
  let directoryImages = []
  let directoryMessage = initial.backgroundDir ? "" : "未设置背景图基地址（必填）"
  let directoryRequest = 0

  function defaultMascotName() {
    if (Composer && typeof Composer.Agent === "function") {
      try {
        const resolved = mascotConfig.normalizeName(Composer.Agent())
        if (resolved) return resolved
      } catch {
        // The composer may not be ready before a session opens.
      }
    }
    return mascotConfig.FALLBACK_NAME
  }

  function mascotDisplayName(value) {
    return mascot.displayName(value, defaultMascotName())
  }

  const nameEditor = typeof ctx.CreateEditor === "function" ? ctx.CreateEditor(initial.mascotName || defaultMascotName()) : undefined
  let moodEditors = []
  let mascotMessage = ""

  function ensureMoodEditors(moodsValue, overwrite) {
    const list = Array.isArray(moodsValue) && moodsValue.length ? moodsValue : mascotConfig.defaultMoods()
    const next = []
    for (let i = 0; i < list.length; i += 1) {
      const mood = list[i]
      let existing
      for (let j = 0; j < moodEditors.length; j += 1) {
        if (moodEditors[j].id === mood.id) {
          existing = moodEditors[j]
          break
        }
      }
      if (existing) {
        if (overwrite) {
          if (existing.label.Text() !== mood.label) existing.label.SetText(mood.label)
          if (existing.quote.Text() !== mood.quote) existing.quote.SetText(mood.quote)
        }
        next.push(existing)
      } else if (typeof ctx.CreateEditor === "function") {
        next.push({
          id: mood.id,
          label: ctx.CreateEditor(mood.label),
          quote: ctx.CreateEditor(mood.quote),
        })
      }
    }
    moodEditors = next
  }

  function moodEditorById(id) {
    for (let i = 0; i < moodEditors.length; i += 1) {
      if (moodEditors[i].id === id) return moodEditors[i]
    }
    return undefined
  }

  function editorVersion() {
    const list = []
    if (directoryEditor) list.push(directoryEditor)
    if (nameEditor) list.push(nameEditor)
    for (let i = 0; i < moodEditors.length; i += 1) {
      list.push(moodEditors[i].label)
      list.push(moodEditors[i].quote)
    }
    let out = ""
    for (let i = 0; i < list.length; i += 1) {
      const editor = list[i]
      const version = editor && typeof editor.Version === "function" ? editor.Version() : 0
      out += `${version},`
    }
    return out
  }

  ensureMoodEditors(initial.mascotMoods, false)

  function scheduleTask(seconds, callback) {
    if (typeof task !== "undefined" && task.delay) return task.delay(seconds, callback)
    return setTimeout(callback, seconds * 1000)
  }

  function deferTask(callback) {
    if (typeof task !== "undefined" && typeof task.defer === "function") task.defer(callback)
    else scheduleTask(0, callback)
  }

  function cancelTask(handle) {
    if (!handle) return
    if (typeof task !== "undefined" && task.cancel) task.cancel(handle)
    else if (typeof handle.cancel === "function") handle.cancel()
    else clearTimeout(handle)
  }

  function particleKind(value) {
    if (value.particleKind && value.particleKind !== "auto") return value.particleKind
    return "sakura"
  }

  function particleCount(value) {
    return value.density > 0 ? Math.min(particles.HARD_CAP, Math.round(8 + value.density * 60)) : 0
  }

  let particleState = particles.create(1, { width: 1200, height: 800 }, { count: particleCount(initial), kind: particleKind(initial) })

  function ensureParticles(width, height) {
    const nextWidth = Number(width) > 0 ? Number(width) : particleState.width
    const nextHeight = Number(height) > 0 ? Number(height) : particleState.height
    const kind = particleKind(current())
    const count = particleCount(current())
    if (particleState.width !== nextWidth || particleState.height !== nextHeight || particleState.items.length !== count || (particleState.items[0] && particleState.items[0].kind !== kind)) {
      particleState = particles.create(1, { width: nextWidth, height: nextHeight }, { count, kind })
    }
  }

  function stopTimer() {
    if (timer) cancelTask(timer)
    timer = null
  }

  function tick() {
    timer = null
    if (!windowVisible || !effects.enabled(current())) return
    effects.advance(particleState, TICK_SECONDS, { x: 0, y: 0, active: false }, { speed: current().speed })
    frame.Fire()
    startTimer()
  }

  function startTimer() {
    if (!windowVisible || !effects.enabled(current()) ||
      (!current().flow && !(particleState.items.length && current().speed > 0))) {
      stopTimer()
      return
    }
    if (timer) return
    timer = scheduleTask(TICK_SECONDS, tick)
  }

  function apply(value) {
    if (value && value.background && value.background !== "custom") custom.cancelPending()
    return state.commit(value)
  }

  function update(patch) {
    if (patch && patch.background === "custom" && !custom.currentImage()) {
      pickImage()
      return current()
    }
    return apply(patch)
  }

  function nextBackground() {
    return apply(presets.nextBackgroundPatch(current().background))
  }

  function filterPreset(id) {
    return apply(filters.patchFor(id))
  }

  function panPreset(name) {
    return update(framing.presetPan(name))
  }

  function openSettings() {
    if (Layout && Layout.OpenSettings) Layout.OpenSettings("anime-ui")
  }

  function cycleMood() {
    moodIndex = mascot.next(moodIndex, mascot.listFor(current()).length)
    effects.burst(particleState, { x: particleState.width * 0.22, y: particleState.height * 0.78 }, { life: 0.9 })
    frame.Fire()
    startTimer()
    changed.Fire()
  }

  const custom = customImage.create({
    Images,
    App,
    Workspace,
    System,
    Toast,
    Store,
    background: layer,
    getSettings: current,
    applySettings: (next) => state.commit(next),
    readAbsoluteBytes: directory.readImageBytes,
    pickFileAt: directory.pick,
    onImageChanged() {
      layer.apply(current())
      changed.Fire()
    },
    waitSeconds: (s) => (typeof task !== "undefined" && task.wait ? task.wait(s) : new Promise((r) => setTimeout(r, s * 1000))),
  })

  function promptBaseDirectory(title, description, message) {
    directoryMessage = message
    if (Toast && typeof Toast.Show === "function") Toast.Show({ title, description, duration: 5 })
    if (Layout && typeof Layout.OpenSettings === "function") Layout.OpenSettings("anime-ui")
    changed.Fire()
  }

  async function ensureBaseDirectory() {
    const raw = current().backgroundDir
    if (!raw) {
      promptBaseDirectory(
        "Anime UI 需要先填写背景图基地址",
        "打开 Anime UI 设置，在“背景”里填写绝对目录路径；设置有效后点击自定义图片会直接打开这个目录",
        "必须填写背景图基地址后才能设置自定义图片",
      )
      return null
    }
    const result = await directory.check(raw)
    if (!result.ok) {
      const detail = result.code === "relative"
        ? "背景图基地址必须是绝对目录路径"
        : result.code === "missing"
          ? "背景图基地址不存在或不是文件夹"
          : `无法使用背景图基地址：${result.message || "目录无效"}`
      promptBaseDirectory(
        "Anime UI 背景图基地址无效",
        "请在 Anime UI 设置里检查“背景图基地址”，填写一个存在且可访问的绝对目录",
        detail,
      )
      return null
    }
    directoryImages = result.images
    changed.Fire()
    return { dir: raw, images: result.images }
  }

  async function refreshBackgroundDirectory(dirValue, silent) {
    const target = dirValue === undefined ? current().backgroundDir : dirValue
    const label = backgroundDirectory.normalizeDirectory(target)
    const request = ++directoryRequest
    if (!label) {
      directoryImages = []
      directoryMessage = "未设置背景图基地址（必填），请填写绝对目录路径"
      changed.Fire()
      return
    }
    if (!backgroundDirectory.isAbsoluteDirectory(label)) {
      directoryImages = []
      directoryMessage = "背景图基地址必须是绝对目录路径（不能是相对路径）"
      changed.Fire()
      return
    }
    if (!silent) {
      directoryMessage = "正在检查背景图基地址…"
      changed.Fire()
    }
    const result = await directory.check(label)
    if (request !== directoryRequest) return
    directoryImages = result.ok ? result.images : []
    if (result.ok) {
      const suffix = result.images.length
        ? `${result.images.length} 张图片${result.images.length >= backgroundDirectory.MAX_LISTED_IMAGES ? "（最多列出前 200 张）" : ""}`
        : "目录有效，暂无图片"
      directoryMessage = `${label} · ${suffix}`
    } else if (result.code === "missing") {
      directoryMessage = `${label} · 目录不存在或不是文件夹`
    } else if (result.code === "unsupported") {
      directoryMessage = `${label} · 当前系统不支持访问本地目录`
    } else {
      directoryMessage = `${label} · ${result.message || "无法读取目录"}`
    }
    changed.Fire()
  }

  async function applyBackgroundDirectory(text) {
    const raw = text === undefined && directoryEditor ? directoryEditor.Text() : text
    const nextDir = backgroundDirectory.normalizeDirectory(raw)
    if (!nextDir) {
      if (directoryEditor && directoryEditor.Text() !== "") directoryEditor.SetText("")
      directoryImages = []
      directoryMessage = "必须填写背景图基地址（绝对目录路径）"
      const next = state.commit({ backgroundDir: "" })
      changed.Fire()
      return next
    }
    if (!backgroundDirectory.isAbsoluteDirectory(nextDir)) {
      directoryMessage = "背景图基地址必须是绝对目录路径（不能是相对路径）"
      changed.Fire()
      return current()
    }
    if (directoryEditor && directoryEditor.Text() !== nextDir) directoryEditor.SetText(nextDir)
    const next = state.commit({ backgroundDir: nextDir })
    await refreshBackgroundDirectory(nextDir)
    return next
  }

  async function chooseBackgroundDirectory() {
    if (!Workspace || typeof Workspace.PickDirectoryAsync !== "function") {
      directoryMessage = "当前窗口不支持选择文件夹，请手动填写绝对目录路径"
      changed.Fire()
      return current()
    }
    let chosen
    try {
      chosen = await Workspace.PickDirectoryAsync({ title: "选择背景图基地址" })
    } catch {
      directoryMessage = "选择文件夹失败，请手动填写绝对目录路径"
      changed.Fire()
      return current()
    }
    if (typeof chosen !== "string" || !chosen.trim()) return current()
    const dir = backgroundDirectory.normalizeDirectory(chosen)
    if (directoryEditor) directoryEditor.SetText(dir)
    return applyBackgroundDirectory(dir)
  }

  async function openBackgroundImage(path) {
    const result = await custom.loadPath(path)
    if (result && result.ok) {
      directoryMessage = `已应用：${String(path).split(/[\\/]/).pop()}`
      changed.Fire()
    }
    return result
  }

  async function pickImage() {
    const base = await ensureBaseDirectory()
    if (!base) return { ok: false, reason: "base-dir" }
    return custom.pickImageAt(base.dir)
  }

  async function dropImage(event) {
    const base = await ensureBaseDirectory()
    if (!base) return { ok: false, reason: "base-dir" }
    return custom.dropImage(event)
  }

  async function pasteImage() {
    const base = await ensureBaseDirectory()
    if (!base) return { ok: false, reason: "base-dir" }
    return custom.pasteImage()
  }

  function commitMascot(patch, message) {
    state.commit(patch)
    mascotMessage = message || ""
    changed.Fire()
    return current()
  }

  function applyMascotName(text) {
    const raw = text === undefined && nameEditor ? nameEditor.Text() : text
    const name = mascotConfig.normalizeName(raw === undefined || raw === null ? "" : String(raw))
    if (nameEditor && nameEditor.Text() !== name) nameEditor.SetText(name)
    return commitMascot({ mascotName: name }, name ? `已保存名字：${name}` : `已恢复默认名字：${defaultMascotName()}`)
  }

  function saveMascotMood(index, patch) {
    const moods = mascot.listFor(current())
    const pos = Number(index)
    if (!Number.isInteger(pos) || pos < 0 || pos >= moods.length) return current()
    const editors = moodEditors[pos]
    const rawLabel = patch && patch.label !== undefined ? patch.label : (editors && editors.label ? editors.label.Text() : moods[pos].label)
    const rawQuote = patch && patch.quote !== undefined ? patch.quote : (editors && editors.quote ? editors.quote.Text() : moods[pos].quote)
    const label = mascotConfig.normalizeLabel(rawLabel) || "状态"
    const quote = mascotConfig.normalizeQuote(rawQuote)
    const id = moods[pos].id
    const next = moods.slice()
    next[pos] = { id, label, quote }
    state.commit({ mascotMoods: next })
    ensureMoodEditors(current().mascotMoods, false)
    const saved = moodEditorById(id)
    if (saved) {
      if (saved.label.Text() !== label) saved.label.SetText(label)
      if (saved.quote.Text() !== quote) saved.quote.SetText(quote)
    }
    mascotMessage = `已保存状态：${label}`
    changed.Fire()
    return current()
  }

  function addMascotMood() {
    const moods = mascot.listFor(current())
    if (moods.length >= mascotConfig.MAX_MOODS) {
      mascotMessage = `最多支持 ${mascotConfig.MAX_MOODS} 个状态`
      changed.Fire()
      return current()
    }
    const created = mascotConfig.createMood(moods)
    state.commit({ mascotMoods: moods.concat([created]) })
    ensureMoodEditors(current().mascotMoods, false)
    mascotMessage = `已添加状态“${created.label}”，修改文字后点击保存`
    changed.Fire()
    return current()
  }

  function removeMascotMood(index) {
    const moods = mascot.listFor(current())
    if (moods.length <= 1) {
      mascotMessage = "至少保留一个状态"
      changed.Fire()
      return current()
    }
    const pos = Number(index)
    if (!Number.isInteger(pos) || pos < 0 || pos >= moods.length) return current()
    const removed = moods[pos]
    state.commit({ mascotMoods: moods.slice(0, pos).concat(moods.slice(pos + 1)) })
    ensureMoodEditors(current().mascotMoods, false)
    mascotMessage = `已删除状态：${removed.label}`
    changed.Fire()
    return current()
  }

  function resetMascotMoods() {
    moodIndex = 0
    state.commit({ mascotMoods: mascotConfig.defaultMoods() })
    ensureMoodEditors(current().mascotMoods, true)
    mascotMessage = "已恢复默认状态"
    changed.Fire()
    return current()
  }

  if (Images && typeof Images.Load === "function") {
    try {
      mascotHandle = Images.Load("assets/mascot.jpg", { maxSize: 128 })
    } catch {
      mascotHandle = undefined
    }
  }

  layer.apply(current())
  startTimer()
  custom.restoreSaved()

  storedSettings.Changed.Connect(() => {
    const before = current()
    const next = storedSettings.Get()
    if (next && next.background !== before.background) custom.cancelPending()
    state.receive(next)
    const after = current()
    if (JSON.stringify(after.mascotMoods) !== JSON.stringify(before.mascotMoods)) {
      ensureMoodEditors(after.mascotMoods, true)
      changed.Fire()
    }
    if (after.mascotName !== before.mascotName) {
      const shown = after.mascotName || defaultMascotName()
      if (nameEditor && nameEditor.Text() !== shown) nameEditor.SetText(shown)
      changed.Fire()
    }
  })

  if (App && App.VisibilityChanged && typeof App.VisibilityChanged.Connect === "function") {
    App.VisibilityChanged.Connect((visible) => {
      windowVisible = Boolean(visible)
      startTimer()
    })
  }

  const actions = {
    apply,
    update,
    nextBackground,
    filterPreset,
    panPreset,
    recomputeAutoFilter: custom.recomputeAutoFilter,
    canAnalyze: custom.canAnalyze,
    framingLimits(value) {
      const geometry = layer.geometry()
      if (!geometry) return undefined
      const crop = framing.cropWindow(value, geometry.image.width, geometry.image.height, geometry.width, geometry.height)
      return { x: crop.fracW < 0.9999, y: crop.fracH < 0.9999 }
    },
    dropImage,
    pasteImage,
    pickImage,
    customHandle: custom.currentImage,
    backgroundDirectory: () => ({
      editor: directoryEditor,
      images: directoryImages.map((item) => ({ ...item })),
      message: directoryMessage,
      canChoose: !!(Workspace && typeof Workspace.PickDirectoryAsync === "function"),
    }),
    applyBackgroundDir: applyBackgroundDirectory,
    refreshBackgroundDirectory: () => refreshBackgroundDirectory(),
    chooseBackgroundDir: chooseBackgroundDirectory,
    openBackgroundImage,
    mascotSettings: () => ({
      nameEditor,
      defaultName: defaultMascotName(),
      moods: current().mascotMoods.map((item) => ({ ...item })),
      moodEditors: moodEditors.map((item) => ({ id: item.id, label: item.label, quote: item.quote })),
      message: mascotMessage,
      maxMoods: mascotConfig.MAX_MOODS,
    }),
    applyMascotName,
    saveMascotMood,
    addMascotMood,
    removeMascotMood,
    resetMascotMoods,
    openSettings,
    current,
  }

  commands.register(ctx, actions)
  if (initial.backgroundDir) refreshBackgroundDirectory(initial.backgroundDir, true)

  ctx.AddSettingsPage({
    id: "anime-ui",
    title: "Anime UI",
    description: "独立设置背景、滤镜与动画",
    icon: "sparkle",
    render(view, props) {
      return view.Memo("anime-ui-settings", `${changed.Version()}:${editorVersion()}`, () =>
        settingsPage.render(view, props, current(), actions),
      )
    },
  })

  let refreshPending = false

  ctx.AddSlot({
    id: "particles",
    at: "window.overlay",
    order: 1,
    render(view, props) {
      const textureStatus = layer.imageStatus()
      const version = `${frame.Version()}:${changed.Version()}:${props.width || 0}x${props.height || 0}:${textureStatus}`
      const node = view.Memo("anime-ui-particles", version, () => {
        if (layer.setViewport(props.width, props.height)) deferTask(() => changed.Fire())
        ensureParticles(props.width, props.height)
        return effects.slotNode(view, props, current(), particleState)
      })

      if (layer.needsRefresh() && !refreshPending) {
        refreshPending = true
        deferTask(() => {
          refreshPending = false
          if (layer.needsRefresh()) {
            layer.refresh()
            frame.Fire()
            changed.Fire()
          }
        })
      }

      return node
    },
  })

  ctx.AddSlot({
    id: "mascot",
    at: "sidebar.footer",
    order: 20,
    render(view, props) {
      return view.Memo("anime-ui-mascot", `${changed.Version()}:${moodIndex}:${mascotDisplayName(current())}`, () =>
        mascot.render(view, props, current(), {
          moodIndex,
          handle: mascotHandle,
          image: "assets/mascot.jpg",
          moods: mascot.listFor(current()),
          name: mascotDisplayName(current()),
          defaultName: defaultMascotName(),
          onPress: cycleMood,
        }),
      )
    },
  })

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    ctx.Disposing.Connect(() => {
      stopTimer()
      custom.dispose()
      layer.destroy()
    })
  }

  return { ...actions, changed }
})
