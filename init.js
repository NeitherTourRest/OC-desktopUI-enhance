const plugin = require("@opencode/plugin")
const settings = require("./lib/settings")
const presets = require("./lib/presets")
const filters = require("./lib/filters")
const framing = require("./lib/framing")
const background = require("./lib/background")
const particles = require("./lib/particles")
const effects = require("./lib/effects")
const mascot = require("./lib/mascot")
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
  const directory = backgroundDirectory.create({ Workspace })
  let directoryImages = []
  let directoryMessage = ""
  let directoryRequest = 0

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
      custom.pickImage()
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
    moodIndex = mascot.next(moodIndex)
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
    onImageChanged() {
      layer.apply(current())
      changed.Fire()
    },
    waitSeconds: (s) => (typeof task !== "undefined" && task.wait ? task.wait(s) : new Promise((r) => setTimeout(r, s * 1000))),
  })

  async function refreshBackgroundDirectory(dirValue, silent) {
    if (!Workspace || typeof Workspace.ListDirAsync !== "function") return
    const target = dirValue === undefined ? current().backgroundDir : dirValue
    const request = ++directoryRequest
    if (!silent) {
      directoryMessage = "正在读取背景图目录…"
      changed.Fire()
    }
    const result = await directory.list(target)
    if (request !== directoryRequest) return
    directoryImages = result.images
    const label = backgroundDirectory.normalizeDirectory(target) || "项目根目录"
    directoryMessage = result.ok
      ? (result.images.length ? `${label} · ${result.images.length} 张图片` : `${label} · 没有图片，把图片放进这个目录后点刷新`)
      : result.message
    changed.Fire()
  }

  function applyBackgroundDirectory(text) {
    const raw = text === undefined && directoryEditor ? directoryEditor.Text() : text
    const nextDir = backgroundDirectory.normalizeDirectory(raw)
    if (!backgroundDirectory.isValidDirectory(nextDir)) {
      directoryMessage = "背景图目录必须是当前项目内的相对路径"
      changed.Fire()
      return current()
    }
    if (directoryEditor && directoryEditor.Text() !== nextDir) directoryEditor.SetText(nextDir)
    const next = state.commit({ backgroundDir: nextDir })
    refreshBackgroundDirectory(nextDir)
    return next
  }

  async function openBackgroundImage(path) {
    const result = await custom.loadPath(path)
    if (result && result.ok) {
      directoryMessage = `已应用：${String(path).split("/").pop()}`
      changed.Fire()
    }
    return result
  }

  if (Workspace && Workspace.FileChanged && typeof Workspace.FileChanged.Connect === "function") {
    Workspace.FileChanged.Connect((path) => {
      const target = backgroundDirectory.normalizeDirectory(current().backgroundDir)
      const file = String(path || "").replace(/\\/g, "/").replace(/^\.\//, "")
      const inside = target ? file === target || file.startsWith(`${target}/`) : !file.includes("/")
      if (!inside || !backgroundDirectory.isImageName(file)) return
      // Images added or removed in the configured directory refresh the list quietly.
      refreshBackgroundDirectory(target, true)
    })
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
    const next = storedSettings.Get()
    if (next && next.background !== current().background) custom.cancelPending()
    state.receive(next)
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
    dropImage: custom.dropImage,
    pasteImage: custom.pasteImage,
    pickImage: custom.pickImage,
    customHandle: custom.currentImage,
    backgroundDirectory: () => ({
      editor: directoryEditor,
      images: directoryImages.map((item) => ({ ...item })),
      message: directoryMessage,
    }),
    applyBackgroundDir: applyBackgroundDirectory,
    refreshBackgroundDirectory: () => refreshBackgroundDirectory(),
    openBackgroundImage,
    openSettings,
    current,
  }

  commands.register(ctx, actions)
  refreshBackgroundDirectory(initial.backgroundDir)

  ctx.AddSettingsPage({
    id: "anime-ui",
    title: "Anime UI",
    description: "独立设置背景、滤镜与动画",
    icon: "sparkle",
    render(view, props) {
      const editorVersion = directoryEditor && typeof directoryEditor.Version === "function" ? directoryEditor.Version() : 0
      return view.Memo("anime-ui-settings", `${changed.Version()}:${editorVersion}`, () =>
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
      return view.Memo("anime-ui-mascot", `${changed.Version()}:${moodIndex}`, () =>
        mascot.render(view, props, current(), {
          moodIndex,
          handle: mascotHandle,
          image: "assets/mascot.jpg",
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
