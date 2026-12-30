const test = require("node:test")
const assert = require("node:assert/strict")
const path = require("node:path")
const settings = require("../lib/settings")
const mascotConfig = require("../lib/mascot-config")

test("defaults returns the canonical settings", () => {
  assert.deepEqual(settings.defaults(), {
    enabled: true,
    preset: "sakura-night",
    background: "sakura-night",
    brightness: 0.82,
    blur: 0,
    dim: 0.25,
    density: 0.35,
    speed: 0.55,
    glow: 0.6,
    flow: false,
    performance: false,
    reducedMotion: false,
    paused: false,
    mascot: true,
    mascotName: "",
    mascotMoods: mascotConfig.defaultMoods(),
    zoom: 1,
    panX: 0.5,
    panY: 0.5,
    fitMode: "cover",
    particleKind: "auto",
    autoFilter: true,
    backgroundDir: "",
  })
})

test("normalize clamps framing zoom and pan and validates fitMode", () => {
  const tooLow = settings.normalize({ zoom: 0.4, panX: -2, panY: 7, fitMode: "banana" })
  assert.equal(tooLow.zoom, 1)
  assert.equal(tooLow.panX, 0)
  assert.equal(tooLow.panY, 1)
  assert.equal(tooLow.fitMode, "cover")

  const tooHigh = settings.normalize({ zoom: 9, fitMode: "fit" })
  assert.equal(tooHigh.zoom, 3)
  assert.equal(tooHigh.fitMode, "fit")
  assert.equal(settings.normalize({ fitMode: "stretch" }).fitMode, "stretch")
})

test("normalize fills missing values and clamps numbers", () => {
  const value = settings.normalize({ brightness: 4, blur: -2, dim: "0.5", density: Number.NaN, speed: 9 })
  assert.equal(value.brightness, 1)
  assert.equal(value.blur, 0)
  assert.equal(value.dim, 0.5)
  assert.equal(value.density, 0.35)
  assert.equal(value.speed, 2)
  assert.equal(value.preset, "sakura-night")
  assert.equal(value.enabled, true)
})

test("normalize falls back to the default preset for an unknown id", () => {
  assert.equal(settings.normalize({ preset: "does-not-exist" }).preset, "sakura-night")
  assert.equal(settings.normalize({ background: "does-not-exist" }).background, "sakura-night")
})

test("normalize allows a custom background with a preset palette", () => {
  const value = settings.normalize({ preset: "aurora", background: "custom" })
  assert.equal(value.background, "custom")
  assert.equal(value.preset, "aurora")
})

test("normalize coerces boolean settings", () => {
  const value = settings.normalize({ enabled: 0, performance: 1, reducedMotion: "yes", paused: null, mascot: "" })
  assert.equal(value.enabled, false)
  assert.equal(value.performance, true)
  assert.equal(value.reducedMotion, true)
  assert.equal(value.paused, false)
  assert.equal(value.mascot, false)
})

test("background base directory has no default and only accepts absolute paths", () => {
  const base = settings.normalize({ background: "custom", dim: 0.4, density: 0.2 })
  const dir = path.resolve("fixtures", "walls")
  const next = settings.mergePatch(base, { backgroundDir: ` "${dir}\\" ` })
  assert.equal(next.backgroundDir, dir)
  assert.equal(next.background, "custom")
  assert.equal(next.dim, 0.4)
  assert.equal(next.density, 0.2)
  assert.equal(settings.normalize({}).backgroundDir, "")
  assert.equal(settings.normalize({ backgroundDir: "backgrounds" }).backgroundDir, "", "legacy relative values are cleared, not used as defaults")
  assert.equal(settings.normalize({ backgroundDir: "./walls" }).backgroundDir, "")
  assert.equal(settings.normalize({ backgroundDir: "../pictures" }).backgroundDir, "")
  assert.equal(settings.normalize({ backgroundDir: "/opt/pictures/" }).backgroundDir, "/opt/pictures")
})

test("mascot name and moods keep current defaults and accept custom entries", () => {
  const fresh = settings.defaults()
  assert.equal(fresh.mascotName, "")
  assert.deepEqual(fresh.mascotMoods, mascotConfig.defaultMoods())
  const labels = fresh.mascotMoods.map((item) => item.label)
  assert.ok(labels.includes("得意") && labels.includes("想吃鱼"))

  fresh.mascotMoods[0].label = "changed"
  assert.equal(settings.defaults().mascotMoods[0].label, "犯困", "defaults must return fresh mood objects")

  const saved = settings.normalize({
    mascotName: "  小鱼  ",
    mascotMoods: [
      { id: "proud", label: " 得意 ", quote: " 哼 " },
      { label: "想吃鱼", quote: "今晚吃鱼" },
      { label: "  ", quote: "  " },
      "invalid",
    ],
  })
  assert.equal(saved.mascotName, "小鱼")
  assert.deepEqual(saved.mascotMoods, [
    { id: "proud", label: "得意", quote: "哼" },
    { id: "mood-1", label: "想吃鱼", quote: "今晚吃鱼" },
  ])

  const legacy = settings.normalize({ mascot: true })
  assert.deepEqual(legacy.mascotMoods, mascotConfig.defaultMoods(), "old saved settings fall back to the current default states")
  assert.deepEqual(settings.normalize({ mascotMoods: [] }).mascotMoods, mascotConfig.defaultMoods())
  assert.equal(settings.normalize({ mascotName: 123 }).mascotName, "")
})

test("mergePatch keeps color preset and background image fully independent", () => {
  const base = settings.normalize({ preset: "sakura-night", background: "custom" })
  const colorChanged = settings.mergePatch(base, { preset: "aurora" })
  assert.equal(colorChanged.preset, "aurora")
  assert.equal(colorChanged.background, "custom", "changing palette must never overwrite custom background")

  const bgChanged = settings.mergePatch(base, { background: "neon-rain" })
  assert.equal(bgChanged.background, "neon-rain")
  assert.equal(bgChanged.preset, "sakura-night", "changing background must never overwrite palette")

  assert.equal(settings.normalize({ particleKind: "rain" }).particleKind, "rain")
  assert.equal(settings.normalize({ particleKind: "invalid" }).particleKind, "auto")
})
