const test = require("node:test")
const assert = require("node:assert/strict")
const framing = require("../lib/framing")
const settings = require("../lib/settings")

test("fitModeIndex maps modes to shader branch codes", () => {
  assert.equal(framing.fitModeIndex("cover"), 0)
  assert.equal(framing.fitModeIndex("fit"), 1)
  assert.equal(framing.fitModeIndex("stretch"), 2)
  assert.equal(framing.fitModeIndex("nope"), 0)
})

test("cropWindow computes aspect-preserving cover crop and pan offsets", () => {
  // 16:9 image (1600x900) into square window (1000x1000): image wider than window -> crops width only
  const base = settings.defaults()
  const left = framing.cropWindow({ ...base, panX: 0 }, 1600, 900, 1000, 1000)
  assert.equal(left.fracH, 1)
  assert.ok(Math.abs(left.fracW - (1 / (16 / 9))) < 1e-9)
  assert.equal(left.offsetX, 0)
  assert.equal(left.offsetY, 0)

  const right = framing.cropWindow({ ...base, panX: 1 }, 1600, 900, 1000, 1000)
  assert.ok(Math.abs(right.offsetX - (1 - left.fracW)) < 1e-9)
  assert.ok(Math.abs(right.offsetX + right.fracW - 1) < 1e-9, "rightmost pan still keeps crop inside image bounds")

  const zoomed = framing.cropWindow({ ...base, zoom: 2, panX: 0.5, panY: 0.5 }, 1600, 900, 1000, 1000)
  assert.ok(Math.abs(zoomed.fracW - left.fracW / 2) < 1e-9)
  assert.ok(Math.abs(zoomed.fracH - 0.5) < 1e-9)
  assert.ok(Math.abs(zoomed.offsetY - 0.25) < 1e-9, "centered vertical crop of half height starts at 0.25")
})

test("cropWindow fit mode shows full source and stretch mode allows independent fill", () => {
  const fit = framing.cropWindow({ ...settings.defaults(), fitMode: "fit", zoom: 1 }, 1920, 1080, 1000, 1000)
  assert.equal(fit.fracW, 1)
  assert.equal(fit.fracH, 1)
  const stretch = framing.cropWindow({ ...settings.defaults(), fitMode: "stretch", zoom: 1 }, 1920, 1080, 1000, 1000)
  assert.equal(stretch.fracW, 1)
  assert.equal(stretch.fracH, 1)
})

test("panByDrag requires down anchor, pans image under cursor (drag right -> pan left) and clamps", () => {
  const ctrl = framing.createDragTracker()
  const value = settings.normalize({ zoom: 1.5, panX: 0.5, panY: 0.5 })
  // 16:9 image into square window: fracW = (1/(16/9)) / 1.5
  const win = { width: 1000, height: 1000 }

  assert.equal(ctrl.panByDrag(value, { phase: "move", fx: 0.8, fy: 0.5 }, 1600, 900, win), null, "move without down must not jump crop")

  assert.equal(ctrl.panByDrag(value, { phase: "down", fx: 0.5, fy: 0.5 }, 1600, 900, win), null)
  const moved = ctrl.panByDrag(value, { phase: "move", fx: 0.7, fy: 0.4 }, 1600, 900, win)
  assert.ok(moved, "move with anchor returns patch")
  assert.ok(moved.panX < value.panX, "dragging image right moves crop window left in source coordinates")
  assert.ok(moved.panY > value.panY, "dragging image up (fy decreases) moves crop window down")
  assert.ok(moved.panX >= 0 && moved.panX <= 1 && moved.panY >= 0 && moved.panY <= 1)

  // Multiple move events must be relative to fixed down anchor (not cumulative runaway)
  const movedAgain = ctrl.panByDrag(value, { phase: "move", fx: 0.7, fy: 0.4 }, 1600, 900, win)
  assert.deepEqual(movedAgain, moved, "repeated same pointer position yields same pan (idempotent relative to anchor)")

  assert.deepEqual(ctrl.panByDrag(value, { phase: "up", fx: 0.7, fy: 0.4 }, 1600, 900, win), moved)
  assert.equal(ctrl.panByDrag(value, { phase: "move", fx: 0.2, fy: 0.2 }, 1600, 900, win), null, "after up anchor cleared")

  ctrl.panByDrag(value, { phase: "down", fx: 0.5, fy: 0.5 }, 1600, 900, win)
  assert.equal(ctrl.panByDrag(value, { phase: "move", fx: 0.99, fy: 0.01, cancelled: true }, 1600, 900, win), null, "cancelled drag returns null and clears anchor")
})

test("presetPan returns predictable framing presets", () => {
  assert.deepEqual(framing.presetPan("center"), { panX: 0.5, panY: 0.5 })
  assert.deepEqual(framing.presetPan("top"), { panY: 0 })
  assert.deepEqual(framing.presetPan("bottom"), { panY: 1 })
  assert.deepEqual(framing.presetPan("reset"), { zoom: 1, panX: 0.5, panY: 0.5, fitMode: "cover" })
})

test("a quick drag uses final release coordinates even without a move event", () => {
  const drag = framing.createDragTracker()
  const value = settings.normalize({ zoom: 2 })
  drag.panByDrag(value, { phase: "down", fx: 0.5, fy: 0.5 }, 800, 800, { width: 800, height: 800 })
  const patch = drag.panByDrag(value, { phase: "up", fx: 0.25, fy: 0.75 }, 800, 800, { width: 800, height: 800 })
  assert.ok(patch.panX > 0.5 && patch.panY < 0.5)
})

test("drag preserves the stored position on an axis with no crop travel", () => {
  const drag = framing.createDragTracker()
  const value = settings.normalize({ panX: 0.4, panY: 0.6 })
  const bounds = { width: 800, height: 800 }
  drag.panByDrag(value, { phase: "down", fx: 0.5, fy: 0.5 }, 1600, 800, bounds)
  const patch = drag.panByDrag(value, { phase: "move", fx: 0.25, fy: 0.75 }, 1600, 800, bounds)
  assert.ok(patch.panX > 0.4)
  assert.equal(patch.panY, 0.6)
})
