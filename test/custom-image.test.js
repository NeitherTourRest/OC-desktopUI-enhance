const test = require("node:test")
const assert = require("node:assert/strict")
const path = require("node:path")
const background = require("../lib/background")
const settings = require("../lib/settings")
const customImage = require("../lib/custom-image")

// Boundary double for host Images + Shaders services. Mirrors documented ImageState
// states and Rune's rule that SetWindowShader only binds textures with pixels ready.
function makeHost() {
  const states = new Map()
  const pixelsReady = new Set(["builtin-texture"])
  const released = []
  let nextId = 100
  let activeContribution = null

  const Images = {
    FromEncoded(bytes) {
      if (!bytes || !bytes.length) return null
      const id = ++nextId
      states.set(id, { status: "loading", width: undefined, height: undefined, error: undefined })
      return id
    },
    Load() {
      return "builtin-texture"
    },
    State(image) {
      if (!states.has(image)) throw new Error(`unknown image handle ${image}`)
      return { ...states.get(image) }
    },
    Release(image) {
      released.push(image)
    },
  }

  function markLoaded(id) {
    states.set(id, { status: "loaded", width: 1920, height: 1080, error: undefined })
    pixelsReady.add(id)
  }

  function markFailed(id, error = "cannot decode image") {
    states.set(id, { status: "failed", width: undefined, height: undefined, error })
  }

  const Shaders = {
    Load() {
      return "shader-bg"
    },
    Release() {
      return true
    },
    Uniforms() {
      return "uf-1"
    },
    ReleaseUniforms() {
      return true
    },
    SetUniforms() {
      return true
    },
    SetWindowShader(_target, spec) {
      const bound = []
      for (const ref of spec.textures || []) {
        const id = typeof ref === "object" ? ref.image : ref
        if (pixelsReady.has(id)) bound.push({ image: id, fit: ref && ref.fit })
      }
      activeContribution = { spec, textures: bound }
      return {
        Withdraw() {
          if (activeContribution && activeContribution.spec === spec) activeContribution = null
        },
      }
    },
  }

  return {
    Images,
    Shaders,
    markLoaded,
    markFailed,
    getContribution: () => activeContribution,
    released,
  }
}

function makeEnv(overrides = {}) {
  const host = overrides.host || makeHost()
  const toasts = []
  const dataFiles = new Map()
  let storedSettings = overrides.settings ? settings.normalize(overrides.settings) : settings.defaults()

  const Store = {
    Value(_name, fallback) {
      return {
        Get: () => storedSettings || fallback,
        Set: (next) => {
          storedSettings = settings.normalize(next)
        },
      }
    },
  }

  const App = {
    WriteDataFileAsync: async (name, bytes) => {
      if (overrides.beforeWrite) await overrides.beforeWrite(bytes)
      dataFiles.set(name, new Uint8Array(bytes))
      if (overrides.afterWrite) await overrides.afterWrite(bytes)
      return { ok: true }
    },
    ReadDataBytesAsync: overrides.readSaved || (async (name) => (dataFiles.has(name) ? new Uint8Array(dataFiles.get(name)) : null)),
    DeleteDataFileAsync: async (name) => {
      dataFiles.delete(name)
      return true
    },
  }

  const Workspace = overrides.Workspace || {
    ReadBytesAsync: async (p) => (p === "fixtures/bg.png" ? new Uint8Array([137, 80, 78, 71]) : null),
  }
  const System = overrides.System || {
    ClipboardImageAsync: async () => null,
  }
  const Toast = { Show: (spec) => toasts.push(spec) }

  const ctx = {
    GetService(name) {
      if (name === "Images") return host.Images
      if (name === "Shaders") return host.Shaders
      return undefined
    },
  }
  const layer = background.create(ctx, storedSettings)
  layer.apply(storedSettings)

  let clockMs = 0
  let pollCount = 0

  const controller = customImage.create({
    Images: host.Images,
    App,
    Workspace,
    System,
    Toast,
    Store,
    background: layer,
    getSettings: () => storedSettings,
    applySettings: (next) => {
      const normalized = settings.normalize(next)
      Store.Value("settings", settings.defaults()).Set(normalized)
      storedSettings = normalized
      layer.apply(storedSettings)
      return storedSettings
    },
    readAbsoluteBytes: overrides.readAbsoluteBytes,
    pickFileAt: overrides.pickFileAt,
    waitSeconds: async (s) => {
      clockMs += s * 1000
      pollCount += 1
      if (overrides.onPoll) overrides.onPoll(host, pollCount)
    },
    now: () => clockMs,
    timeoutMs: overrides.timeoutMs || 1000,
    delaySeconds: 0.1,
  })

  return {
    host,
    toasts,
    dataFiles,
    layer,
    controller,
    settings: () => storedSettings,
    edit: (patch) => { storedSettings = settings.mergePatch(storedSettings, patch) },
  }
}

test("waitForImage polls loading states and resolves once loaded", async () => {
  const states = [
    { status: "loading", width: undefined, height: undefined, error: undefined },
    { status: "loading", width: 1920, height: 1080, error: undefined },
    { status: "loaded", width: 1920, height: 1080, error: undefined },
  ]
  let i = 0
  const Images = { State: () => states[Math.min(i++, states.length - 1)] }
  let now = 0
  const res = await customImage.waitForImage(Images, 7, {
    now: () => now,
    timeoutMs: 1000,
    delaySeconds: 0.05,
    waitSeconds: async (s) => { now += s * 1000 },
  })
  assert.equal(res.ok, true)
  assert.equal(res.status, "loaded")
  assert.equal(i, 3)
})

test("waitForImage stops immediately on failed state without polling further", async () => {
  let waits = 0
  const Images = { State: () => ({ status: "failed", width: undefined, height: undefined, error: "bad jpeg" }) }
  const res = await customImage.waitForImage(Images, 9, {
    waitSeconds: async () => { waits += 1 },
    timeoutMs: 5000,
  })
  assert.equal(res.ok, false)
  assert.equal(res.status, "failed")
  assert.equal(res.error, "bad jpeg")
  assert.equal(waits, 0)
})

test("dropImage attaches custom texture only AFTER image decoding reaches loaded", async () => {
  let sawCustomBeforeLoaded = false
  const env = makeEnv({
    onPoll: (host, poll) => {
      if (env.settings().background === "custom" && host.getContribution().textures[0].image !== 101) {
        sawCustomBeforeLoaded = true
      }
      if (poll === 3) host.markLoaded(101)
    },
  })

  const done = env.controller.dropImage({ paths: ["fixtures/bg.png"], x: 10, y: 20 })
  await Promise.resolve()
  assert.equal(env.settings().background, "sakura-night", "must keep preset while custom image is still loading")

  const result = await done
  assert.equal(result.ok, true)
  assert.equal(sawCustomBeforeLoaded, false)
  assert.equal(env.settings().background, "custom")
  const contrib = env.host.getContribution()
  assert.equal(contrib.textures.length, 1, "window shader must receive the custom texture")
  assert.equal(contrib.textures[0].image, 101)
  assert.ok(env.dataFiles.get("custom-background.bin") && env.dataFiles.get("custom-background.bin").length > 0, "file bytes persisted for restart restore")
})

test("dropImage outside workspace keeps preset background and suggests clipboard", async () => {
  const env = makeEnv()
  const beforeContrib = env.host.getContribution()
  const result = await env.controller.dropImage({ paths: ["pictures/photo.png"] })
  assert.equal(result.ok, false)
  assert.equal(env.settings().background, "sakura-night")
  assert.equal(env.host.getContribution(), beforeContrib)
  assert.ok(env.toasts.length > 0)
  const last = env.toasts[env.toasts.length - 1]
  assert.match(`${last.title} ${last.description || ""}`, /项目目录|工作区|剪贴板/)
})

test("dropImage rejects non-image extensions and empty events without changing background", async () => {
  const env = makeEnv()
  assert.equal((await env.controller.dropImage({ paths: ["fixtures/readme.txt"] })).ok, false)
  assert.equal((await env.controller.dropImage({})).ok, false)
  assert.equal((await env.controller.dropImage(null)).ok, false)
  assert.equal(env.settings().background, "sakura-night")
})

test("dropImage on corrupt file keeps existing custom image and releases failed handle", async () => {
  const host = makeHost()
  const origFromEncoded = host.Images.FromEncoded
  host.Images.FromEncoded = (bytes) => {
    const id = origFromEncoded(bytes)
    if (id === 102) host.markFailed(102, "invalid png")
    else host.markLoaded(id)
    return id
  }
  const env = makeEnv({
    host,
    Workspace: { ReadBytesAsync: async () => new Uint8Array([1, 2, 3]) },
  })
  const first = await env.controller.loadPath("fixtures/first.png")
  assert.equal(first.ok, true)
  assert.equal(env.host.getContribution().textures[0].image, 101)

  const second = await env.controller.loadPath("fixtures/broken.png")
  assert.equal(second.ok, false)
  assert.equal(env.host.getContribution().textures[0].image, 101, "broken second image must not replace working background")
  assert.ok(host.released.includes(102), "failed handle must be released")
  assert.ok(!host.released.includes(101), "active custom handle must stay alive")
})

test("overlapping custom requests resolve last-request-wins when first finishes decoding later", async () => {
  const host = makeHost()
  const created = []
  let releaseFirst = false
  const origFromEncoded = host.Images.FromEncoded
  host.Images.FromEncoded = (bytes) => {
    const id = origFromEncoded(bytes)
    created.push(id)
    if (id !== 101) host.markLoaded(id)
    return id
  }
  const origState = host.Images.State.bind(host.Images)
  host.Images.State = (id) => {
    if (id === 101 && !releaseFirst) {
      return { status: "loading", width: undefined, height: undefined, error: undefined }
    }
    return origState(id)
  }

  const env = makeEnv({
    host,
    Workspace: { ReadBytesAsync: async () => new Uint8Array([1, 2, 3]) },
  })

  const firstPromise = env.controller.loadPath("fixtures/slow-a.png")
  for (let i = 0; i < 50 && created.length < 1; i += 1) await Promise.resolve()
  assert.deepEqual(created, [101], "first request is already decoding handle 101")

  const secondPromise = env.controller.loadPath("fixtures/fast-b.png")
  const second = await secondPromise
  assert.equal(second.ok, true)
  assert.deepEqual(created, [101, 102])
  assert.equal(env.host.getContribution().textures[0].image, 102)

  releaseFirst = true
  const first = await firstPromise
  assert.equal(first.ok, false)
  assert.equal(env.host.getContribution().textures[0].image, 102, "slower earlier request must not overwrite newer background")
  assert.ok(host.released.includes(101), "superseded decoded handle is released")
})

test("pasteImage with empty clipboard keeps background and notifies user", async () => {
  const env = makeEnv({ System: { ClipboardImageAsync: async () => null } })
  const result = await env.controller.pasteImage()
  assert.equal(result.ok, false)
  assert.equal(env.settings().background, "sakura-night")
  assert.ok(env.toasts.some((t) => /剪贴板/.test(`${t.title} ${t.description || ""}`)))
})

test("pasteImage on clipboard API failure keeps background instead of throwing", async () => {
  const env = makeEnv({ System: { ClipboardImageAsync: async () => { throw new Error("denied") } } })
  const result = await env.controller.pasteImage()
  assert.equal(result.ok, false)
  assert.equal(env.settings().background, "sakura-night")
  assert.ok(env.toasts.length > 0)
})

test("pasteImage applies loaded clipboard handle and clears stale saved file bytes", async () => {
  const System = {
    ClipboardImageAsync: async () => ({ image: 555, width: 640, height: 480 }),
  }
  const host = makeHost()
  host.markLoaded(555)
  const env = makeEnv({ System, host })
  env.dataFiles.set("custom-background.bin", new Uint8Array([1, 2, 3]))

  const result = await env.controller.pasteImage()
  assert.equal(result.ok, true)
  assert.equal(env.settings().background, "custom")
  assert.equal(env.host.getContribution().textures[0].image, 555)
  assert.equal(env.dataFiles.has("custom-background.bin"), false, "clipboard session image must not resurrect an older saved file image after restart")
})

test("explicit recompute on a clipboard background preserves filters and suggests presets", async () => {
  const host = makeHost()
  host.markLoaded(555)
  const env = makeEnv({
    host,
    settings: { dim: 0.77, brightness: 0.41, blur: 0.18, glow: 0.27 },
    System: { ClipboardImageAsync: async () => ({ image: 555 }) },
  })
  assert.equal((await env.controller.pasteImage()).ok, true)
  const before = env.settings()
  assert.deepEqual(await env.controller.recomputeAutoFilter(), { ok: false, reason: "no-bytes" })
  assert.deepEqual(env.settings(), before)
  assert.match(env.toasts.at(-1).description, /剪贴板.*滤镜预设/)
})

test("restoreSaved reconciles background back to preset when no saved image exists", async () => {
  const env = makeEnv({ settings: { background: "custom", preset: "aurora" } })
  const result = await env.controller.restoreSaved()
  assert.equal(result.ok, false)
  assert.equal(env.settings().background, "aurora")
  assert.equal(env.host.getContribution().textures[0].image, "builtin-texture")
})

test("restoring a saved background preserves manual filter settings", async () => {
  const env = makeEnv({
    settings: { background: "custom", autoFilter: true, dim: 0.77 },
    readSaved: async () => new Uint8Array([137, 80, 78, 71]),
    onPoll: (host) => host.markLoaded(101),
  })
  assert.equal((await env.controller.restoreSaved()).ok, true)
  assert.equal(env.settings().dim, 0.77)
})

test("an analysis finishing after a manual edit does not overwrite the edit", async () => {
  let returnSaved
  const env = makeEnv({
    readSaved: () => new Promise((resolve) => { returnSaved = resolve }),
    onPoll: (host) => host.markLoaded(101),
    settings: { autoFilter: false },
  })
  await env.controller.loadPath("fixtures/bg.png")
  const pending = env.controller.recomputeAutoFilter()
  env.edit({ dim: 0.77 })
  returnSaved(new Uint8Array([137, 80, 78, 71]))
  assert.equal((await pending).ok, false)
  assert.equal(env.settings().dim, 0.77)
})

test("an analysis finishing after a file replacement does not change the current filters", async () => {
  let returnSaved
  const env = makeEnv({
    readSaved: () => new Promise((resolve) => { returnSaved = resolve }),
    Workspace: { ReadBytesAsync: async (path) => new Uint8Array([path === "old.png" ? 1 : 2]) },
    onPoll: (host) => { host.markLoaded(101); host.markLoaded(102) },
    settings: { dim: 0.77 },
  })
  assert.equal((await env.controller.loadPath("old.png")).ok, true)
  const before = env.settings()
  const pending = env.controller.recomputeAutoFilter()
  assert.equal((await env.controller.loadPath("new.png")).ok, true)
  returnSaved(new Uint8Array([1]))
  assert.deepEqual(await pending, { ok: false, reason: "aborted" })
  assert.equal(env.controller.currentImage(), 102)
  assert.deepEqual(env.settings(), before)
})

test("recompute cannot analyze newly written bytes before the replacement image is active", async () => {
  let finishWrite
  let didWrite
  const written = new Promise((resolve) => { didWrite = resolve })
  const env = makeEnv({
    afterWrite: (bytes) => {
      if (bytes[0] !== 2) return
      return new Promise((resolve) => { finishWrite = resolve; didWrite() })
    },
    Workspace: { ReadBytesAsync: async (path) => new Uint8Array([path === "old.png" ? 1 : 2]) },
    onPoll: (host) => { host.markLoaded(101); host.markLoaded(102) },
    settings: { autoFilter: false, dim: 0.77 },
  })
  assert.equal((await env.controller.loadPath("old.png")).ok, true)
  const replacement = env.controller.loadPath("new.png")
  await written
  try {
    assert.equal(env.controller.currentImage(), 101)
    assert.equal((await env.controller.recomputeAutoFilter()).ok, false)
    assert.equal(env.settings().dim, 0.77)
  } finally {
    finishWrite()
    assert.equal((await replacement).ok, true)
  }
})

test("a late startup restore cannot replace a newly pasted image", async () => {
  let returnSaved
  const host = makeHost()
  host.markLoaded(555)
  const env = makeEnv({
    host, settings: { background: "custom" },
    System: { ClipboardImageAsync: async () => ({ image: 555 }) },
    readSaved: () => new Promise((resolve) => { returnSaved = resolve }),
    onPoll: (h) => h.markLoaded(101),
  })
  const restore = env.controller.restoreSaved()
  await env.controller.pasteImage()
  returnSaved(new Uint8Array([137, 80, 78, 71]))
  assert.equal((await restore).ok, false)
  assert.equal(env.controller.currentImage(), 555)
})

test("a cancelled picker does not discard a saved image that is still restoring", async () => {
  let finishRead
  const env = makeEnv({
    settings: { background: "custom" },
    Workspace: { PickFileAsync: async () => [] },
    readSaved: () => new Promise((resolve) => { finishRead = resolve }),
    onPoll: (host) => host.markLoaded(101),
  })
  const restore = env.controller.restoreSaved()
  assert.equal((await env.controller.pickImage()).reason, "cancelled")
  finishRead(new Uint8Array([137, 80, 78, 71]))
  assert.equal((await restore).ok, true)
  assert.equal(env.controller.currentImage(), 101)
})

test("newer file remains the saved image even if an older write started first and stalls", async () => {
  let releaseOld
  let started
  const oldStarted = new Promise((resolve) => { started = resolve })
  const env = makeEnv({
    settings: { autoFilter: false },
    Workspace: { ReadBytesAsync: async (p) => new Uint8Array([p.endsWith("old.png") ? 1 : 2]) },
    beforeWrite: (bytes) => {
      if (bytes[0] !== 1) return
      return new Promise((resolve) => { releaseOld = resolve; started() })
    },
    onPoll: (host) => { host.markLoaded(101); host.markLoaded(102) },
  })
  const old = env.controller.loadPath("old.png")
  await oldStarted
  const fresh = env.controller.loadPath("new.png")
  await new Promise((resolve) => setImmediate(resolve))
  releaseOld()
  await old
  assert.equal((await fresh).ok, true)
  assert.equal(env.dataFiles.get("custom-background.bin")[0], 2)
  assert.equal(env.controller.currentImage(), 102)
})

test("restoreSaved reloads persisted custom bytes on a fresh controller and applies them", async () => {
  const env1 = makeEnv({
    onPoll: (host) => {
      host.markLoaded(101)
    },
  })
  const r1 = await env1.controller.loadPath("fixtures/bg.png")
  assert.equal(r1.ok, true)
  assert.equal(env1.dataFiles.get("custom-background.bin").length, 4)

  // Simulate a fresh app window: fresh Images host and fresh background layer, same App dataFiles.
  const host2 = makeHost()
  const layer2 = background.create(
    { GetService: (n) => (n === "Images" ? host2.Images : n === "Shaders" ? host2.Shaders : undefined) },
    env1.settings(),
  )
  let current = env1.settings()
  const ctrl2 = customImage.create({
    Images: host2.Images,
    App: {
      ReadDataBytesAsync: async (name) => (env1.dataFiles.has(name) ? new Uint8Array(env1.dataFiles.get(name)) : null),
      WriteDataFileAsync: async (name, b) => env1.dataFiles.set(name, b),
      DeleteDataFileAsync: async (name) => env1.dataFiles.delete(name),
    },
    Workspace: {},
    System: {},
    Toast: { Show() {} },
    background: layer2,
    getSettings: () => current,
    applySettings: (next) => { current = settings.normalize(next); layer2.apply(current); return current },
    waitSeconds: async () => {
      host2.markLoaded(101)
    },
    now: Date.now,
    timeoutMs: 500,
  })
  layer2.apply(current)
  const restored = await ctrl2.restoreSaved()
  assert.equal(restored.ok, true)
  assert.equal(current.background, "custom")
  assert.equal(host2.Images.State(ctrl2.currentImage()).status, "loaded")
  assert.equal(layer2.params(current, undefined, true).custom, true)
})

test("withDeadline resolves with fallback when operation never settles", async () => {
  let fired = null
  const fakeTimer = (seconds, resolve) => {
    fired = { seconds, resolve }
  }
  const never = new Promise(() => {})
  const resultPromise = customImage.withDeadline(never, 5, "TIMEOUT", fakeTimer)
  assert.equal(fired.seconds, 5)
  fired.resolve()
  assert.equal(await resultPromise, "TIMEOUT")
})

test("dropImage does not hang or leave background broken when ReadBytesAsync never resolves", async () => {
  const Workspace = {
    ReadBytesAsync: () => new Promise(() => {}), // hangs forever like offline headless
  }
  const env = makeEnv({ Workspace })
  // Inject deterministic timer through deps of a dedicated controller instance
  let timeoutResolve
  const ctrl = customImage.create({
    Images: env.host.Images,
    App: {},
    Workspace,
    System: {},
    Toast: { Show: (t) => env.toasts.push(t) },
    background: env.layer,
    getSettings: () => env.settings(),
    applySettings: () => {},
    readTimeoutSeconds: 4,
    scheduleTimer: (_s, cb) => { timeoutResolve = cb },
    clearTimer: () => {},
    waitSeconds: async () => {},
  })
  const p = ctrl.dropImage({ paths: ["fixtures/hanging.png"] })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(typeof timeoutResolve, "function", "loadPath scheduled a timeout guard for ReadBytesAsync")
  timeoutResolve()
  const res = await p
  assert.equal(res.ok, false)
  assert.equal(env.settings().background, "sakura-night")
  assert.ok(env.toasts.length > 0)
})

test("pickImage uses native picker with image extensions and loads chosen file", async () => {
  let receivedOpts
  const Workspace = {
    PickFileAsync: async (opts) => {
      receivedOpts = opts
      return ["fixtures/bg.png"]
    },
    ReadBytesAsync: async () => new Uint8Array([1, 2, 3]),
  }
  const env = makeEnv({
    Workspace,
    onPoll: (host) => host.markLoaded(101),
  })
  const res = await env.controller.pickImage()
  assert.equal(res.ok, true)
  assert.ok(Array.isArray(receivedOpts.extensions) && receivedOpts.extensions.includes("png"))
  assert.equal(receivedOpts.multiple, false)
  assert.equal(env.settings().background, "custom")
})

test("pickImageAt opens the configured base directory and loads absolute images through the host bridge", async () => {
  const seen = []
  let workspaceReads = 0
  const bytes = new Uint8Array([137, 80, 78, 71])
  const baseDir = path.resolve("pictures", "walls")
  const chosen = path.join(baseDir, "bg.png")
  const env = makeEnv({
    Workspace: {
      ReadBytesAsync: async () => { workspaceReads += 1; return null },
    },
    pickFileAt: async (dir) => {
      seen.push(["pick", dir])
      return { ok: true, code: "picked", path: chosen }
    },
    readAbsoluteBytes: async (file) => {
      seen.push(["read", file])
      return bytes
    },
    onPoll: (host) => host.markLoaded(101),
  })
  const res = await env.controller.pickImageAt(baseDir)
  assert.equal(res.ok, true)
  assert.deepEqual(seen, [["pick", baseDir], ["read", chosen]])
  assert.equal(workspaceReads, 0, "absolute picks must not depend on the active workspace")
  assert.equal(env.settings().background, "custom")
  assert.equal(env.dataFiles.get("custom-background.bin").length, 4)

  const missing = await makeEnv({
    pickFileAt: async () => ({ ok: false, code: "missing", message: "no such directory" }),
  }).controller.pickImageAt(path.resolve("gone"))
  assert.equal(missing.ok, false)
  assert.equal(missing.reason, "missing")
})

test("loadPath treats absolute paths as base-directory files instead of workspace files", async () => {
  let workspaceReads = 0
  let absoluteReads = 0
  const env = makeEnv({
    Workspace: {
      ReadBytesAsync: async () => { workspaceReads += 1; return null },
    },
    readAbsoluteBytes: async () => {
      absoluteReads += 1
      return { tooLarge: true }
    },
  })
  const res = await env.controller.loadPath(path.resolve("pictures", "huge.png"))
  assert.equal(res.ok, false)
  assert.equal(res.reason, "size")
  assert.equal(workspaceReads, 0)
  assert.equal(absoluteReads, 1)
})
