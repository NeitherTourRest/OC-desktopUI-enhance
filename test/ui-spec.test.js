const test = require("node:test")
const assert = require("node:assert/strict")
const settingsPage = require("../lib/settings-page")
const commands = require("../lib/commands")

test("settings options include presets and custom background", () => {
  const options = settingsPage.backgroundOptions()
  assert.ok(options.some((item) => item.value === "custom"))
  assert.ok(options.some((item) => item.value === "sakura-night"))
  assert.ok(options.every((item) => typeof item.value === "string" && typeof item.label === "string"))
})

test("command descriptors have unique ids and handlers", () => {
  const list = commands.descriptors()
  assert.deepEqual(list.map((item) => item.id).sort(), ["next-background", "paste-image", "pick-image", "settings"])
  assert.ok(list.some((item) => item.runKey === "openSettings"))
  assert.equal(new Set(list.map((item) => item.id)).size, list.length)
  assert.ok(list.every((item) => typeof item.runKey === "string" && typeof item.title === "string"))
})

test("slash commands expose custom background paste and pick shortcuts", () => {
  const list = commands.descriptors()
  assert.ok(list.some((item) => item.slash === "anime-paste" && item.runKey === "pasteImage"))
  assert.ok(list.some((item) => item.slash === "anime-pick" && item.runKey === "pickImage"))
})
