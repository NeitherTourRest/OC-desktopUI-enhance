const test = require("node:test")
const assert = require("node:assert/strict")
const path = require("node:path")
const directory = require("../lib/background-directory")

test("normalizes a relative directory and rejects paths outside the workspace", () => {
  assert.equal(directory.normalizeDirectory("  backgrounds\\walls/ "), "backgrounds/walls")
  assert.equal(directory.normalizeDirectory("./backgrounds"), "backgrounds")
  assert.equal(directory.normalizeDirectory("."), "")
  assert.equal(directory.normalizeDirectory(""), "")
  assert.equal(directory.isValidDirectory("../pictures"), false)
  assert.equal(directory.isValidDirectory(path.resolve("pictures")), false)
  assert.equal(directory.isValidDirectory("/pictures"), false)
  assert.equal(directory.isValidDirectory("backgrounds/walls"), true)
})

test("lists only image files sorted by name and exposes their workspace path", async () => {
  let asked = "sentinel"
  const Workspace = {
    ListDirAsync: async (path) => {
      asked = path
      return [
        { name: "z.jpg", path: "backgrounds/z.jpg", isDir: false, size: 2 },
        { name: "notes.txt", path: "backgrounds/notes.txt", isDir: false, size: 3 },
        { name: "sub", path: "backgrounds/sub", isDir: true, size: 0 },
        { name: "a.png", path: "backgrounds/a.png", isDir: false, size: 1 },
        { name: "B.WEBP", path: "backgrounds/B.WEBP", isDir: false, size: 4 },
      ]
    },
  }
  const result = await directory.create({ Workspace }).list("backgrounds/")
  assert.equal(asked, "backgrounds")
  assert.equal(result.ok, true)
  assert.deepEqual(result.images.map((item) => item.name), ["a.png", "B.WEBP", "z.jpg"])
  assert.equal(result.images[0].path, "backgrounds/a.png")
})

test("read failures stay calm and never return stale entries", async () => {
  const result = await directory.create({
    Workspace: { ListDirAsync: async () => { throw new Error("outside workspace") } },
  }).list("missing")
  assert.equal(result.ok, false)
  assert.deepEqual(result.images, [])
  assert.match(result.message, /目录|读取|相对/)
})
