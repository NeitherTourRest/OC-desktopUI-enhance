const test = require("node:test")
const assert = require("node:assert/strict")
const mascot = require("../lib/mascot")

test("moods have unique ids and original quotes", () => {
  const moods = mascot.moods()
  assert.ok(moods.length >= 3)
  assert.equal(new Set(moods.map((item) => item.id)).size, moods.length)
  assert.equal(new Set(moods.map((item) => item.quote)).size, moods.length)
})

test("next cycles through moods", () => {
  const count = mascot.moods().length
  assert.equal(mascot.next(0), 1)
  assert.equal(mascot.next(count - 1), 0)
  assert.equal(mascot.next(-1), 0)
})
