const test = require("node:test")
const assert = require("node:assert/strict")
const Module = require("node:module")
const settings = require("../lib/settings")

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
