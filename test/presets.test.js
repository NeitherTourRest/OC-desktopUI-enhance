const test = require("node:test")
const assert = require("node:assert/strict")
const presets = require("../lib/presets")

test("list contains the default preset and unique ids", () => {
  const list = presets.list()
  assert.ok(list.length >= 3)
  assert.equal(new Set(list.map((item) => item.id)).size, list.length)
  assert.ok(list.some((item) => item.id === "sakura-night"))
})

test("every preset has the fields used by the host adapters", () => {
  for (const item of presets.list()) {
    assert.equal(typeof item.id, "string")
    assert.equal(typeof item.name, "string")
    assert.equal(typeof item.background, "string")
    assert.equal(typeof item.particle, "string")
    assert.equal(typeof item.colors, "object")
    assert.equal(typeof item.colors.dark, "object")
    assert.equal(typeof item.colors.light, "object")
  }
})

test("get returns the default preset for an unknown id", () => {
  assert.equal(presets.get("missing").id, "sakura-night")
  assert.equal(presets.get().id, "sakura-night")
})

test("nextColorPatch changes only preset while nextBackgroundPatch changes only background", () => {
  assert.deepEqual(presets.nextColorPatch("sakura-night"), { preset: "neon-rain" })
  assert.deepEqual(presets.nextColorPatch("aurora"), { preset: "sakura-night" })
  assert.deepEqual(presets.nextBackgroundPatch("custom", "sakura-night"), { background: "neon-rain" })
  assert.deepEqual(presets.nextBackgroundPatch("aurora", "aurora"), { background: "sakura-night" })
})
