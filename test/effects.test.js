const test = require("node:test")
const assert = require("node:assert/strict")
const effects = require("../lib/effects")
const particles = require("../lib/particles")
const settings = require("../lib/settings")

const bounds = { width: 800, height: 600 }

test("flow and particles ignore the background and filter settings", () => {
  const state = particles.create(4, bounds, { count: 3 })
  const active = effects.shapes(state, { flow: true })
  assert.ok(active.length > effects.shapes(state, settings.defaults()).length)
  assert.deepEqual(effects.shapes(state, { flow: true, enabled: false, background: "custom", preset: "aurora", glow: 0 }), active)
})

test("only animation pause and reduced-motion flags affect animation visibility", () => {
  assert.equal(effects.enabled(settings.defaults()), true)
  assert.equal(effects.enabled(settings.normalize({ performance: true })), true)
  assert.equal(effects.enabled(settings.normalize({ reducedMotion: true })), false)
  assert.equal(effects.enabled(settings.normalize({ paused: true })), false)
  assert.equal(effects.enabled(settings.normalize({ enabled: false })), true)
})

test("shapes never exceed the canvas operation cap", () => {
  const state = particles.create(4, bounds, { count: 160 })
  const shapes = effects.shapes(state, settings.defaults())
  assert.ok(shapes.length > 0)
  assert.ok(shapes.length <= effects.MAX_SHAPES)
})

test("shapes contain only supported canvas primitives", () => {
  const state = particles.create(2, bounds, { count: 20 })
  const shapes = effects.shapes(state, settings.defaults())
  assert.ok(shapes.every((shape) => ["circle", "line", "polygon"].includes(shape.kind)))
})

test("burst adds a bounded sparkle and advance ages it", () => {
  const state = particles.create(5, bounds, { count: 4 })
  effects.burst(state, { x: 100, y: 120 }, { now: 1 })
  assert.equal(state.bursts.length, 1)
  effects.advance(state, 1, { x: 0, y: 0, active: false }, { speed: 1 })
  assert.equal(state.bursts.length, 0)
})

test("slotNode returns a non-null canvas even when animation is paused", () => {
  const Module = require("node:module")
  const original = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === "@opencode/ui") return { canvas: (props) => ({ type: "canvas", props }) }
    return original.call(this, request, parent, isMain)
  }
  try {
    const state = particles.create(5, bounds, { count: 4 })
    const activeNode = effects.slotNode({}, { width: 800, height: 600 }, settings.defaults(), state)
    assert.ok(activeNode && activeNode.type === "canvas")
    assert.ok(activeNode.props.shapes.length > 0)

    const perfNode = effects.slotNode({}, { width: 800, height: 600 }, settings.normalize({ paused: true }), state)
    assert.ok(perfNode && perfNode.type === "canvas", "slotNode must not return null when particles are disabled")
    assert.deepEqual(perfNode.props.shapes, [])
    assert.equal(perfNode.props.disabled, true)
  } finally {
    Module._load = original
  }
})
