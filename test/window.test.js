const test = require("node:test")
const assert = require("node:assert/strict")
const Module = require("node:module")
const path = require("node:path")
const settings = require("../lib/settings")

test("window wiring requires a valid base directory before picking a custom image", async () => {
  const pages = []
  const toasts = []
  const opened = []
  const processCalls = []
  const dataFiles = new Map()
  const bindings = []
  const pickedDir = path.resolve("picked")
  const pickedFile = path.join(pickedDir, "wall.png")
  const tempDir = path.resolve("plugin-temp")
  let stored = settings.normalize({ background: "neon-rain", density: 0 })
  let changed
  let dispose
  const store = {
    Get: () => stored,
    Set(value) { stored = value; if (changed) changed() },
    Changed: { Connect(fn) { changed = fn } },
  }
  const decoded = (spec) => Buffer.from(spec.args[spec.args.length - 1], "base64").toString("utf16le")
  const services = {
    Store: { Value: () => store },
    App: {
      Platform: "windows",
      TempDir: () => tempDir,
      ReadDataBytesAsync: async (name, options) => {
        if (options && options.temp) return name.startsWith("pick-") ? new Uint8Array([137, 80, 78, 71]) : null
        return dataFiles.get(name) || null
      },
      WriteDataFileAsync: async (name, bytes) => { dataFiles.set(name, new Uint8Array(bytes)); return { ok: true } },
      DeleteDataFileAsync: async (name, options) => (options && options.temp ? true : dataFiles.delete(name)),
    },
    Images: {
      Load: (src) => src,
      FromEncoded: () => 101,
      State: () => ({ status: "loaded", width: 1200, height: 800 }),
      Release() {},
    },
    Shaders: {
      Load: () => "shader",
      Uniforms: () => "uniforms",
      SetUniforms: () => true,
      ReleaseUniforms() {},
      Release() {},
      SetWindowShader: (_, spec) => { bindings.push(spec); return { Withdraw() {} } },
    },
    Workspace: {
      PickDirectoryAsync: async () => pickedDir,
    },
    Process: {
      RunAsync: async (spec) => {
        processCalls.push(spec)
        const script = decoded(spec)
        if (script.includes("OpenFileDialog")) {
          return { ok: true, stdout: JSON.stringify({ ok: true, code: "picked", path: pickedFile }) }
        }
        if (script.includes("Copy-Item")) {
          return { ok: true, stdout: '{"ok":true,"code":"ok","message":""}' }
        }
        return {
          ok: true,
          stdout: JSON.stringify({
            ok: true,
            code: "ok",
            images: [{ name: "wall.png", path: pickedFile, size: 4 }],
          }),
        }
      },
    },
    Toast: { Show: (spec) => toasts.push(spec) },
    Layout: { OpenSettings: (id) => opened.push(id) },
  }
  const ctx = {
    GetService: (name) => services[name],
    AddCommand() {},
    AddSettingsPage: (page) => pages.push(page),
    AddSlot() {},
    Disposing: { Connect(fn) { dispose = fn } },
    CreateSignal() {
      let version = 0
      return { Fire() { version += 1 }, Version: () => version }
    },
    CreateEditor(text) {
      let value = text
      return { Text: () => value, SetText: (next) => { value = next }, Version: () => 0 }
    },
  }
  const load = Module._load
  const oldTask = global.task
  Module._load = function (request, parent, isMain) {
    if (request === "@opencode/plugin") return { defineWindow: (setup) => setup }
    if (request === "@opencode/ui") return {}
    return load.call(this, request, parent, isMain)
  }
  global.task = {
    delay() { return { cancel() {} } },
    cancel() {},
  }
  try {
    const actions = require("../init")(ctx)
    actions.update({ background: "custom" })
    await Promise.resolve()
    assert.equal(stored.background, "neon-rain", "custom background is not selected before a base directory is set")
    assert.equal(toasts.length, 1)
    assert.match(`${toasts[0].title} ${toasts[0].description}`, /基地址/)
    assert.deepEqual(opened, ["anime-ui"])
    assert.match(actions.backgroundDirectory().message, /必须填写/)
    assert.equal(processCalls.length, 0, "no picker opens before a base directory is set")

    await actions.applyBackgroundDir(pickedDir)
    assert.equal(stored.backgroundDir, pickedDir)
    assert.deepEqual(actions.backgroundDirectory().images.map((item) => item.name), ["wall.png"])

    const chosen = await actions.chooseBackgroundDir()
    assert.equal(chosen.backgroundDir, pickedDir)
    assert.equal(processCalls.length, 2, "apply and choose both verify the chosen folder")

    const picked = await actions.pickImage()
    assert.equal(picked.ok, true)
    assert.equal(stored.background, "custom")
    assert.equal(actions.customHandle(), 101)
    assert.ok(dataFiles.get("custom-background.bin") && dataFiles.get("custom-background.bin").length === 4)
    const pickerCall = processCalls.find((spec) => decoded(spec).includes("OpenFileDialog"))
    assert.ok(pickerCall, "clicking custom image opens a picker")
    assert.equal(pickerCall.env.ANIME_UI_DIR, pickedDir, "the picker starts in the configured base directory")
    assert.ok(actions.backgroundDirectory().message.includes(pickedDir))
  } finally {
    if (dispose) dispose()
    Module._load = load
    global.task = oldTask
  }
})

test("window wiring updates GPU and saved settings through real registered handlers", async () => {
  const pages = []
  const slots = []
  const writes = []
  const bindings = []
  const timers = new Set()
  let stored = settings.normalize({ background: "neon-rain", density: 0, zoom: 2 })
  let changed, dispose, uniforms
  const store = {
    Get: () => stored,
    Set(value) { stored = value; writes.push(value); changed() },
    Changed: { Connect(fn) { changed = fn } },
  }
  const services = {
    Store: { Value: () => store },
    App: { ReadDataBytesAsync: async () => null },
    Images: { Load: (src) => src, State: () => ({ status: "loaded", width: 1200, height: 800 }) },
    Shaders: {
      Load: () => "shader",
      Uniforms: () => "uniforms",
      SetUniforms: (_, next) => { uniforms = next },
      ReleaseUniforms() {},
      Release() {},
      SetWindowShader: (_, spec) => { bindings.push(spec); return { Withdraw() {} } },
    },
  }
  const ctx = {
    GetService: (name) => services[name],
    AddTheme() { throw new Error("Plugin must not override appearance") },
    AddCommand() {},
    AddTitlebarItem() { throw new Error("Plugin must not add decorative controls") },
    AddSettingsPage: (page) => pages.push(page),
    AddSlot: (slot) => slots.push(slot),
    Disposing: { Connect(fn) { dispose = fn } },
    CreateSignal() {
      let version = 0
      return { Fire() { version += 1 }, Version: () => version }
    },
  }
  const node = (props, children) => ({ props, children })
  const ui = Object.fromEntries(["col", "row", "frame", "image", "settingsList", "settingsRow", "button", "slider", "switch", "canvas"].map((name) => [name, node]))
  ui.text = (text, props) => node({ ...props, text })
  const load = Module._load
  const oldTask = global.task
  Module._load = function (request, parent, isMain) {
    if (request === "@opencode/plugin") return { defineWindow: (setup) => setup }
    if (request === "@opencode/ui") return ui
    return load.call(this, request, parent, isMain)
  }
  global.task = {
    delay(_seconds, callback) { timers.add(callback); return callback },
    cancel(callback) { timers.delete(callback) },
  }
  try {
    const actions = require("../init")(ctx)
    const view = { Memo: (_key, _version, render) => render() }
    function find(tree, key) {
      if (tree?.props?.key === key) return tree
      for (const child of Array.isArray(tree?.children) ? tree.children : [tree?.children]) {
        if (!child) continue
        const result = find(child, key)
        if (result) return result
      }
    }
    const tree = pages[0].render(view, {})
    assert.equal(stored.background, "neon-rain")
    assert.equal(bindings.length, 1)
    assert.equal(bindings[0].textures[0].image, "assets/neon-rain.jpg")
    find(tree, "anime-dim-increase").props.onPress()
    assert.equal(stored.dim, 0.30)
    assert.equal(uniforms[0], 0.30)
    const slide = find(tree, "anime-pan-x").props.onChange
    slide({ committed: false, numberValue: 0.75 })
    assert.equal(writes.length, 1)
    assert.equal(uniforms[9], 0.5)
    slide({ committed: true, numberValue: 0.75 })
    assert.equal(uniforms[9], 0.75)
    assert.equal(stored.panX, uniforms[9])
    assert.equal(writes.length, 2)
    const overlay = slots.find((slot) => slot.at === "window.overlay")
    assert.deepEqual(overlay.render(view, { width: 1200, height: 800 }).props.shapes, [])
    assert.deepEqual(slots.map((slot) => slot.at), ["window.overlay", "sidebar.footer"])
    const footer = slots.find((slot) => slot.at === "sidebar.footer")
    const mascotNode = footer.render(view, {})
    assert.match(JSON.stringify(mascotNode), /oioi · 犯困/, "sidebar footer mascot renders in the bottom-left slot")
    mascotNode.props.onPress()
    assert.match(JSON.stringify(footer.render(view, {})), /oioi · 星星眼/, "clicking the mascot cycles its mood")
    actions.update({ mascot: false })
    assert.equal(footer.render(view, {}), null, "mascot switch hides the sidebar footer")
    actions.update({ mascot: true })
    assert.ok(footer.render(view, {}), "mascot switch shows the sidebar footer again")
    find(tree, "anime-bg-enabled").props.onChange({ checked: false })
    actions.update({ flow: true })
    assert.ok(overlay.render(view, { width: 1200, height: 800 }).props.shapes.length > 0,
      "animation remains visible with background off")
    actions.update({ enabled: true, paused: true })
    assert.equal(bindings.at(-1).textures[0].image, "assets/neon-rain.jpg")
    assert.deepEqual(overlay.render(view, { width: 1200, height: 800 }).props.shapes, [])
    await Promise.resolve()
  } finally {
    if (dispose) dispose()
    Module._load = load
    global.task = oldTask
  }
})
