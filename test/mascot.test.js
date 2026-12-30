const test = require("node:test")
const assert = require("node:assert/strict")
const mascot = require("../lib/mascot")
const config = require("../lib/mascot-config")

test("moods have unique ids and original quotes", () => {
  const moods = mascot.moods()
  assert.ok(moods.length >= 3)
  assert.equal(new Set(moods.map((item) => item.id)).size, moods.length)
  assert.equal(new Set(moods.map((item) => item.quote)).size, moods.length)
})

test("next cycles through moods and honors custom lengths", () => {
  const count = mascot.moods().length
  assert.equal(mascot.next(0), 1)
  assert.equal(mascot.next(count - 1), 0)
  assert.equal(mascot.next(-1), 0)
  assert.equal(mascot.next(1, 2), 0)
  assert.equal(mascot.next(0, 5), 1)
  assert.equal(mascot.next(4, 5), 0)
})

test("current wraps custom mood lists", () => {
  const list = [
    { id: "a", label: "得意", quote: "哼" },
    { id: "b", label: "想吃鱼", quote: "小鱼干" },
  ]
  assert.equal(mascot.current(0, list).label, "得意")
  assert.equal(mascot.current(1, list).label, "想吃鱼")
  assert.equal(mascot.current(3, list).label, "想吃鱼")
})

test("displayName prefers a custom name, then the default agent name, then oioi", () => {
  assert.equal(mascot.displayName({ mascotName: " 小鱼 " }, "build"), "小鱼")
  assert.equal(mascot.displayName({ mascotName: "" }, "build"), "build")
  assert.equal(mascot.displayName({ mascotName: "" }, ""), "oioi")
  assert.equal(mascot.listFor({ mascotMoods: [{ label: "得意", quote: "哼" }] })[0].label, "得意")
  assert.deepEqual(mascot.listFor({}), config.defaultMoods())
})

test("render uses custom name and mood state", () => {
  const Module = require("node:module")
  const original = Module._load
  const node = (props, children) => ({ props, children })
  const ui = {
    col: node,
    row: node,
    image: node,
    text: (text, props) => node({ ...props, text }),
  }
  Module._load = function (request, parent, isMain) {
    if (request === "@opencode/ui") return ui
    return original.call(this, request, parent, isMain)
  }
  try {
    const value = {
      mascot: true,
      preset: "sakura-night",
      mascotName: "小鱼",
      mascotMoods: [
        { id: "proud", label: "得意", quote: "哼，今天的代码也有本喵守护。" },
        { id: "fish", label: "想吃鱼", quote: "今晚加餐！" },
      ],
    }
    const first = mascot.render(null, {}, value, { moodIndex: 0 })
    assert.match(JSON.stringify(first), /小鱼 · 得意/)
    const second = mascot.render(null, {}, value, { moodIndex: 1 })
    assert.match(JSON.stringify(second), /小鱼 · 想吃鱼/)
    assert.match(JSON.stringify(second), /今晚加餐！/)

    const stateNamed = mascot.render(null, {}, { mascot: true, preset: "sakura-night" }, {
      moodIndex: 0,
      name: "build",
      moods: [{ id: "a", label: "开心", quote: "" }],
    })
    assert.match(JSON.stringify(stateNamed), /build · 开心/)
    assert.ok(!JSON.stringify(stateNamed).includes("今晚加餐"), "empty quote is not rendered")
  } finally {
    Module._load = original
  }
})
