const test = require("node:test")
const assert = require("node:assert/strict")
const particles = require("../lib/particles")

const bounds = { width: 800, height: 600 }

test("create is deterministic for the same seed and options", () => {
  const first = particles.create(7, bounds, { count: 24 })
  const second = particles.create(7, bounds, { count: 24 })
  assert.deepEqual(first, second)
})

test("create respects the requested count and hard cap", () => {
  const state = particles.create(1, bounds, { count: 999, cap: 32 })
  assert.equal(state.items.length, 32)
  assert.ok(state.items.every((item) => item.x >= 0 && item.x <= bounds.width))
  assert.ok(state.items.every((item) => item.y >= 0 && item.y <= bounds.height))
})

test("step advances particles and keeps them inside the bounds", () => {
  const state = particles.create(3, bounds, { count: 12 })
  const before = state.items.map((item) => ({ x: item.x, y: item.y }))
  particles.step(state, 1 / 60, { x: 100, y: 100, active: true }, { speed: 1 })
  const after = state.items.map((item) => ({ x: item.x, y: item.y }))
  assert.notDeepEqual(after, before)
  assert.ok(after.every((item) => item.x >= 0 && item.x <= bounds.width))
  assert.ok(after.every((item) => item.y >= 0 && item.y <= bounds.height))
})

test("step never grows the particle list", () => {
  const state = particles.create(9, bounds, { count: 8 })
  particles.step(state, 5, { x: 0, y: 0, active: false }, { speed: 2 })
  assert.equal(state.items.length, 8)
})
