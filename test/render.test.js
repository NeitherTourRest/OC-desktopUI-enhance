const test = require("node:test")
const assert = require("node:assert/strict")
const Module = require("node:module")
const settings = require("../lib/settings")

function mockUi() {
  const node = (props, children) => ({ props, children })
  return {
    col: node,
    row: node,
    box: node,
    frame: node,
    text(content, props) {
      if (props && "bold" in props) throw new Error("unknown prop `bold`")
      return node({ ...props, content })
    },
    image: node,
    field: node,
    shader: node,
    button: node,
    select: node,
    switch: node,
    slider: node,
    settingsRow: node,
    settingsList: node,
    canvas: node,
  }
}

function collectNodes(tree, predicate, acc = []) {
  if (!tree || typeof tree !== "object") return acc
  if (Array.isArray(tree)) {
    for (const item of tree) collectNodes(item, predicate, acc)
    return acc
  }
  if (predicate(tree)) acc.push(tree)
  for (const value of Object.values(tree)) {
    if (value && typeof value === "object") collectNodes(value, predicate, acc)
  }
  return acc
}

function renderWithMock(fn) {
  const original = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === "@opencode/ui") return mockUi()
    return original.call(this, request, parent, isMain)
  }
  try {
    return fn()
  } finally {
    Module._load = original
  }
}

test("settings page renders without unsupported text props", () => {
  renderWithMock(() => {
    const settingsPage = require("../lib/settings-page")
    const value = settings.defaults()
    assert.ok(settingsPage.render(null, {}, value, {
      update() {}, dropImage() {}, pasteImage() {}, pickImage() {}, resetBackground() {},
    }))
  })
})

test("custom background card offers separate file and clipboard actions and a drop target", () => {
  renderWithMock(() => {
    const settingsPage = require("../lib/settings-page")
    const called = []
    const actions = {
      update() {},
      dropImage: () => called.push("drop"),
      pasteImage: () => called.push("paste"),
      pickImage: () => called.push("pick"),
      customHandle: () => 777,
    }
    const tree = settingsPage.render(null, {}, settings.normalize({ background: "custom" }), actions)
    const frames = collectNodes(tree, (n) => typeof n.props?.onFileDrop === "function")
    assert.ok(frames.length >= 1, "drop zone frame with onFileDrop exists")

    const buttons = collectNodes(tree, (n) => typeof n.props?.onPress === "function" && typeof n.props?.text === "string")
    const clickByText = (needle) => {
      const btn = buttons.find((b) => String(b.props.text).includes(needle))
      assert.ok(btn, `button matching ${needle} exists`)
      btn.props.onPress()
    }
    clickByText("选择自定义图片")
    clickByText("粘贴")
    assert.deepEqual(called, ["pick", "paste"])

    const keys = buttons.map((b) => b.props.key)
    assert.ok(keys.includes("anime-pick-image"), "file picker button has a stable key")
    assert.ok(keys.includes("anime-paste-image"), "clipboard button has a stable key")

    const card = collectNodes(tree, (node) => node.props?.key === "anime-custom-card")[0]
    assert.equal(card, frames[0], "the visible custom image controls are the drop target")
    assert.equal(card.children.length, 1, "frame wraps its content in a single layout container")
    assert.equal(collectNodes(card, (node) => node.props?.image === 777).length, 1)
  })
})

test("settings page exposes interactive manual background framing controls", () => {
  renderWithMock(() => {
    const settingsPage = require("../lib/settings-page")
    const patches = []
    const actions = {
      update: (p) => patches.push(p),
      dropImage() {}, pasteImage() {}, pickImage() {}, resetBackground() {},
      customHandle: () => 555,
      panPreset: (name) => patches.push({ preset: name }),
    }
    const tree = settingsPage.render(null, {}, settings.normalize({ zoom: 1.8, panX: 0.2, fitMode: "cover" }), actions)

    const drags = collectNodes(tree, (n) => typeof n.props?.onDrag === "function")
    assert.equal(drags.length, 0, "do not expose the unreliable framing drag pad");

    const sliders = collectNodes(tree, (n) => typeof n.props?.onChange === "function" && n.props.min !== undefined && n.props.max !== undefined)
    const maxVals = sliders.map((s) => s.props.max)
    assert.ok(maxVals.includes(3), "zoom slider goes up to 3")
    assert.ok(maxVals.includes(1), "panX/panY sliders go from 0 to 1")

    const buttons = collectNodes(tree, (n) => typeof n.props?.onPress === "function" && typeof n.props?.key === "string")
    const clickKey = (k) => {
      const b = buttons.find((x) => x.props.key === k)
      assert.ok(b, `button ${k} exists`)
      b.props.onPress()
    }
    clickKey("anime-pan-center")
    clickKey("anime-pan-left")
    clickKey("anime-pan-right")
    clickKey("anime-pan-top")
    clickKey("anime-pan-bottom")
    clickKey("anime-pan-reset")
    assert.deepEqual(patches, [
      { preset: "center" }, { panX: 0 }, { panX: 1 }, { preset: "top" }, { preset: "bottom" }, { preset: "reset" },
    ])
  })
})

test("settings exposes background, filters, animation and mascot as independent inline sections", () => {
  renderWithMock(() => {
    const settingsPage = require("../lib/settings-page")
    const patches = []
    const actions = {
      update: (p) => patches.push(p),
      filterPreset: (id) => patches.push({ filter: id }),
      recomputeAutoFilter: () => patches.push({ calculate: true }),
    }
    const tree = settingsPage.render(null, {}, settings.defaults(), actions)

    const [background, filter, animation, mascot] = tree.children
    assert.deepEqual(tree.children.map((node) => node.props.key), [
      "anime-background-section", "anime-filter-section", "anime-animation-section", "anime-mascot-section",
    ])

    const selects = collectNodes(tree, (n) => Array.isArray(n.props?.options) && typeof n.props?.onChange === "function")
    assert.equal(selects.length, 0, "settings do not open detached popup selects")
    const control = (section, key) => {
      const result = collectNodes(section, (node) => node.props?.key === key)
      assert.equal(result.length, 1, `one control for ${key}`)
      return result[0].props
    }
    control(background, "anime-background-neon-rain").onPress()
    control(background, "anime-fit-mode-fit").onPress()
    control(background, "anime-bg-enabled").onChange({ checked: false })
    for (const id of ["clear", "soft", "night", "reset"]) control(filter, `anime-filter-${id}`).onPress()
    control(filter, "anime-auto-filter-run").onPress()
    control(animation, "anime-particle-kind-rain").onPress()
    control(animation, "anime-paused").onChange({ checked: false })
    control(animation, "anime-flow").onChange({ checked: true })
    control(mascot, "anime-mascot").onChange({ checked: false })

    assert.deepEqual(patches, [
      { background: "neon-rain" }, { fitMode: "fit" }, { enabled: false },
      { filter: "clear" }, { filter: "soft" }, { filter: "night" }, { filter: "reset" }, { calculate: true },
      { particleKind: "rain" }, { paused: true }, { flow: true }, { mascot: false },
    ])
    const removed = collectNodes(tree, (node) => /^anime-(palette|performance|reset-all|open-appearance|auto-filter$)/.test(node.props?.key))
    assert.deepEqual(removed, [])
  })
})

test("mascot stays visible independently of background visibility and hides when turned off", () => {
  renderWithMock(() => {
    const mascot = require("../lib/mascot")
    const base = settings.defaults()
    assert.ok(mascot.render(null, {}, { ...base, mascot: true }, { moodIndex: 0 }), "mascot shows by default")
    assert.ok(mascot.render(null, {}, { ...base, enabled: false, mascot: true }, { moodIndex: 0 }),
      "hiding background does not hide mascot")
    assert.equal(mascot.render(null, {}, { ...base, mascot: false }, { moodIndex: 0 }), null,
      "mascot switch hides the mascot")
  })
})

test("mascot customization exposes name and editable state rows", () => {
  renderWithMock(() => {
    const page = require("../lib/settings-page")
    const calls = []
    const editor = (text) => ({ Text: () => text, SetText: (value) => { text = value } })
    const actions = {
      update() {},
      mascotSettings: () => ({
        nameEditor: editor("build"),
        defaultName: "build",
        moods: [{ id: "proud", label: "得意" }, { id: "hungry", label: "想吃鱼" }],
        moodEditors: [
          { id: "proud", label: editor("得意"), quote: editor("哼") },
          { id: "hungry", label: editor("想吃鱼"), quote: editor("小鱼干") },
        ],
        message: "提示",
        maxMoods: 24,
      }),
      applyMascotName: (text) => calls.push(["name", text]),
      saveMascotMood: (index, patch) => calls.push(["save", index, patch]),
      addMascotMood: () => calls.push(["add"]),
      removeMascotMood: (index) => calls.push(["remove", index]),
      resetMascotMoods: () => calls.push(["reset"]),
    }
    const tree = page.render(null, {}, settings.defaults(), actions)
    const byKey = (key) => collectNodes(tree, (node) => node.props?.key === key)[0]
    const nameField = byKey("anime-mascot-name")
    assert.ok(nameField, "mascot name field exists")
    nameField.props.onSubmit({ text: "小鱼" })
    byKey("anime-mascot-name-save").props.onPress()
    byKey("anime-mascot-mood-0-label").props.onSubmit({ text: "超得意" })
    byKey("anime-mascot-mood-0-quote").props.onSubmit({ text: "今天超棒" })
    byKey("anime-mascot-mood-0-save").props.onPress()
    byKey("anime-mascot-mood-1-remove").props.onPress()
    byKey("anime-mascot-mood-add").props.onPress()
    byKey("anime-mascot-mood-reset").props.onPress()
    assert.deepEqual(calls, [
      ["name", "小鱼"],
      ["name", undefined],
      ["save", 0, { label: "超得意" }],
      ["save", 0, { quote: "今天超棒" }],
      ["save", 0, undefined],
      ["remove", 1],
      ["add"],
      ["reset"],
    ])
    assert.match(JSON.stringify(tree), /当前 OpenCode 默认主智能体名：build/)
    assert.match(JSON.stringify(tree), /提示/)

    const single = page.render(null, {}, settings.defaults(), {
      ...actions,
      mascotSettings: () => ({
        ...actions.mascotSettings(),
        moodEditors: [{ id: "proud", label: editor("得意"), quote: editor("哼") }],
      }),
    })
    const singleByKey = (key) => collectNodes(single, (node) => node.props?.key === key)[0]
    assert.equal(singleByKey("anime-mascot-mood-0-remove").props.disabled, true, "last state cannot be removed")
  })
})

test("slider commits only on committed events so live dragging is never interrupted by rerender", () => {
  renderWithMock(() => {
    const settingsPage = require("../lib/settings-page")
    const patches = []
    const actions = { update: (p) => patches.push(p) }
    const tree = settingsPage.render(null, {}, settings.defaults(), actions)
    const sliders = collectNodes(tree, (n) => typeof n.props?.onChange === "function" && n.props.min !== undefined && n.props.max !== undefined)
    const dim = sliders.find((s) => s.props.key === "anime-dim")
    assert.ok(dim, "dim slider exists")

    dim.props.onChange({ numberValue: 0.55, committed: false })
    assert.deepEqual(patches, [], "uncommitted drag events must not rerender the settings page mid-drag")

    dim.props.onChange({ numberValue: 0.55, committed: true })
    assert.deepEqual(patches, [{ dim: 0.55 }], "committing a drag updates the setting once")
  })
})

test("background base directory can be edited, chosen, refreshed and image entries selected", () => {
  renderWithMock(() => {
    const page = require("../lib/settings-page")
    const calls = []
    const tree = page.render(null, {}, settings.defaults(), {
      update() {},
      backgroundDirectory: () => ({
        editor: { Text: () => "D:\\Pictures\\walls" },
        message: "D:\\Pictures\\walls · 2 张图片",
        images: [{ name: "a.png", path: "D:\\Pictures\\walls\\a.png" }, { name: "b.jpg", path: "D:\\Pictures\\walls\\b.jpg" }],
        canChoose: true,
      }),
      applyBackgroundDir: (text) => calls.push(["apply", text]),
      chooseBackgroundDir: () => calls.push(["choose"]),
      refreshBackgroundDirectory: () => calls.push(["refresh"]),
      openBackgroundImage: (path) => calls.push(["open", path]),
    })
    const field = collectNodes(tree, (n) => n.props?.key === "anime-bg-dir-input")[0]
    assert.ok(field, "directory field exists")
    assert.match(field.props.placeholder, /绝对|Pictures/i)
    field.props.onSubmit({ text: "D:\\Pictures\\walls" })
    const buttons = collectNodes(tree, (n) => typeof n.props?.onPress === "function" && typeof n.props?.key === "string")
    const click = (key) => {
      const node = buttons.find((item) => item.props.key === key)
      assert.ok(node, `button ${key} exists`)
      node.props.onPress()
    }
    click("anime-bg-dir-apply")
    click("anime-bg-dir-choose")
    click("anime-bg-dir-refresh")
    click("anime-bg-dir-image-1")
    assert.deepEqual(calls, [["apply", "D:\\Pictures\\walls"], ["apply", undefined], ["choose"], ["refresh"], ["open", "D:\\Pictures\\walls\\b.jpg"]])
  })
})

test("all numeric settings have a usable track and non-drag adjustment", () => {
  renderWithMock(() => {
    const page = require("../lib/settings-page")
    let value = settings.defaults()
    const actions = {
      current: () => value,
      update: (patch) => { value = settings.mergePatch(value, patch) },
    }
    const tree = page.render(null, {}, value, actions)
    for (const [id, key, expected] of [
      ["zoom", "zoom", 1.05], ["pan-x", "panX", 0.55], ["pan-y", "panY", 0.55],
      ["dim", "dim", 0.30], ["brightness", "brightness", 0.87], ["blur", "blur", 0.05],
      ["glow", "glow", 0.65], ["density", "density", 0.40], ["speed", "speed", 0.60],
    ]) {
      const find = (suffix) => collectNodes(tree, (node) => node.props?.key === `anime-${id}${suffix}`)[0]
      assert.ok(find("").props.w >= 120, `anime-${id} must reserve track width`)
      find("-increase").props.onPress()
      assert.equal(value[key], expected)
      find("-decrease").props.onPress()
      assert.equal(value[key], settings.defaults()[key])
    }
  })
})

test("unavailable actions explain their state instead of opening or doing nothing", () => {
  renderWithMock(() => {
    const page = require("../lib/settings-page")
    const value = settings.normalize({ fitMode: "fit", zoom: 1, paused: true })
    const tree = page.render(null, {}, value, { canAnalyze: () => false })
    const byKey = (key) => collectNodes(tree, (node) => node.props?.key === key)[0]?.props
    assert.equal(byKey("anime-background-custom"), undefined, "unavailable custom image is not a selection button")
    assert.equal(byKey("anime-next-bg"), undefined)
    assert.equal(byKey("anime-reset-background"), undefined)
    assert.equal(byKey("anime-pan-x").disabled, true)
    assert.equal(byKey("anime-pan-y").disabled, true)
    assert.equal(byKey("anime-zoom").disabled, false)
    assert.equal(byKey("anime-auto-filter-run").disabled, true)
    assert.equal(byKey("anime-paused").checked, false, "display toggle is off when animation is hidden")
    assert.equal(byKey("anime-particle-kind-auto"), undefined)
    assert.equal(byKey("anime-particle-kind-sakura").pressed, true, "legacy default has a visibly selected option")
  })
})

test("cover framing can lock only the axis without room", () => {
  renderWithMock(() => {
    const page = require("../lib/settings-page")
    const tree = page.render(null, {}, settings.defaults(), { framingLimits: () => ({ x: true, y: false }) })
    const byKey = (key) => collectNodes(tree, (node) => node.props?.key === key)[0].props
    assert.equal(byKey("anime-pan-x").disabled, false)
    assert.equal(byKey("anime-pan-y").disabled, true)
    assert.equal(byKey("anime-pan-right").disabled, false)
    assert.equal(byKey("anime-pan-bottom").disabled, true)
  })
})
