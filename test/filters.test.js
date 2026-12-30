const test = require("node:test")
const assert = require("node:assert/strict")
const filters = require("../lib/filters")
const settings = require("../lib/settings")

test("filter presets list has clear presets and reset support", () => {
  const list = filters.list()
  assert.ok(list.length >= 3)
  assert.equal(new Set(list.map((f) => f.id)).size, list.length)
  assert.ok(list.every((f) => typeof f.label === "string" && f.label.length > 0))
})

test("filterPresetPatch touches ONLY the 4 filter sliders and never touches background, palette or crop", () => {
  const current = settings.normalize({
    preset: "sakura-night",
    background: "custom",
    zoom: 1.8,
    panX: 0.2,
    panY: 0.7,
    density: 0.5,
  })
  for (const item of filters.list()) {
    const patch = filters.patchFor(item.id)
    assert.deepEqual(Object.keys(patch).sort(), ["blur", "brightness", "dim", "glow"], "filter preset patch must only contain filter keys")
    const next = settings.mergePatch(current, patch)
    assert.equal(next.background, "custom")
    assert.equal(next.preset, "sakura-night")
    assert.equal(next.zoom, 1.8)
    assert.equal(next.panX, 0.2)
    assert.equal(next.density, 0.5)
  }

  const reset = filters.patchFor("reset")
  assert.deepEqual(Object.keys(reset).sort(), ["blur", "brightness", "dim", "glow"])
})
