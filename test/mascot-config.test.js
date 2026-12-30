const test = require("node:test")
const assert = require("node:assert/strict")
const config = require("../lib/mascot-config")

test("default moods preserve the current mascot states and texts", () => {
  const list = config.defaultMoods()
  assert.deepEqual(list.map((item) => item.label), ["犯困", "星星眼", "得意", "想吃鱼"])
  assert.equal(list[2].quote, "哼，今天的代码也有本喵守护。")
  list[0].label = "changed"
  assert.equal(config.defaultMoods()[0].label, "犯困", "defaults are cloned")
})

test("normalizeMoods trims, limits, deduplicates ids and falls back to defaults", () => {
  assert.deepEqual(config.normalizeMoods(undefined), config.defaultMoods())
  assert.deepEqual(config.normalizeMoods("bad"), config.defaultMoods())
  assert.deepEqual(config.normalizeMoods([{ label: "", quote: "" }, null, 7]), config.defaultMoods())

  const custom = config.normalizeMoods([
    { id: "Proud!", label: "  得意  ", quote: "  哼  " },
    { id: "proud", label: "想吃鱼", quote: "今晚吃鱼" },
    { id: "same", label: "A", quote: "B" },
    { id: "same", label: "C", quote: "D" },
    { label: "只有文字", quote: "" },
    { label: "很长".repeat(30), quote: "字".repeat(300) },
  ])
  assert.deepEqual(custom[0], { id: "proud", label: "得意", quote: "哼" })
  assert.deepEqual(custom[1], { id: "mood-1", label: "想吃鱼", quote: "今晚吃鱼" })
  assert.equal(custom[2].id, "same")
  assert.notEqual(custom[3].id, "same")
  assert.equal(custom[4].label, "只有文字")
  assert.equal(custom[4].quote, "")
  assert.equal(custom[5].label.length, config.MAX_LABEL_LENGTH)
  assert.equal(custom[5].quote.length, config.MAX_QUOTE_LENGTH)

  const capped = config.normalizeMoods(Array.from({ length: 100 }, (_, i) => ({ label: `状态${i}`, quote: "x" })))
  assert.equal(capped.length, config.MAX_MOODS)
  assert.equal(new Set(capped.map((item) => item.id)).size, config.MAX_MOODS)

  const name = config.normalizeName("  小\u0000鱼 " + "x".repeat(60))
  assert.ok(name.startsWith("小 鱼"))
  assert.ok(name.length <= config.MAX_NAME_LENGTH)
  assert.equal(config.normalizeName(42), "")
})

test("createMood picks a unique id and usable default text", () => {
  const base = config.normalizeMoods([])
  const created = config.createMood(base)
  assert.equal(created.id, "mood-1")
  assert.equal(created.label, "新状态")
  assert.ok(created.quote.length > 0)
  const second = config.createMood(base.concat([created]))
  assert.equal(second.id, "mood-2")
  const custom = config.createMood(base, "  得意 ", "  小鱼干  ")
  assert.deepEqual(custom, { id: "mood-1", label: "得意", quote: "小鱼干" })
})
