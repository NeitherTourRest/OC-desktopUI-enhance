const test = require("node:test")
const assert = require("node:assert/strict")
const { create } = require("../lib/controller")

function setup() {
  const rendered = []
  const saved = []
  let controller
  controller = create({ background: "custom", preset: "aurora" }, {
    render: (value, committed) => rendered.push([value, committed]),
    persist: (value) => { saved.push(value); controller.receive(value) },
  })
  return { controller, rendered, saved }
}

test("drag preview never publishes settings; commit preserves an independent palette change", () => {
  const { controller, rendered, saved } = setup()
  controller.previewCrop({ panX: 0.9, preset: "sakura-night" })
  assert.equal(rendered[0][0].panX, 0.9)
  assert.equal(rendered[0][1], false)
  assert.equal(controller.current().panX, 0.5)
  assert.equal(saved.length, 0)
  controller.commit({ preset: "neon-rain" })
  assert.equal(rendered[1][0].panX, 0.9)
  controller.finishCrop()
  assert.equal(saved.length, 2)
  assert.equal(rendered.length, 3)
  assert.equal(saved[1].panX, 0.9)
  assert.equal(saved[1].preset, "neon-rain")
  assert.equal(saved[1].background, "custom")
})

test("cancelled crop restores committed framing without a store write", () => {
  const { controller, rendered, saved } = setup()
  controller.previewCrop({ panY: 0.9 })
  controller.finishCrop(true)
  assert.equal(rendered[1][0].panY, 0.5)
  assert.equal(saved.length, 0)
})

test("external store update renders once without writing back", () => {
  const { controller, rendered, saved } = setup()
  controller.receive({ ...controller.current(), density: 0 })
  assert.equal(rendered[0][0].density, 0)
  assert.equal(rendered[0][1], true)
  assert.equal(saved.length, 0)
})

test("a framing edit supersedes an unfinished drag", () => {
  const { controller, saved } = setup()
  controller.previewCrop({ panX: 0.8 })
  controller.commit({ panX: 0.2 })
  controller.finishCrop()
  assert.equal(controller.current().panX, 0.2)
  assert.equal(saved.length, 1)
})
