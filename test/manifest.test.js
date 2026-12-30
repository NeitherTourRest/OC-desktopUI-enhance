const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const presets = require("../lib/presets")
const pkg = require("../package.json")

const root = path.join(__dirname, "..")

test("manifest declares anime-ui and an existing entry", () => {
  const toml = fs.readFileSync(path.join(root, "plugin.toml"), "utf8")
  assert.match(toml, /id\s*=\s*"anime-ui"/)
  assert.match(toml, /contract\s*=\s*"1\.22"/)
  assert.match(toml, /entry\s*=\s*"init\.js"/)
  assert.match(toml, /capabilities\s*=\s*\[[^\]]*"process"/, "base directory access declares the process capability")
  assert.ok(fs.existsSync(path.join(root, pkg.main)))
  assert.ok(pkg.version.length > 0)
})

test("preset images exist and stay below the file limit", () => {
  for (const item of presets.list()) {
    const file = path.join(root, item.background)
    assert.ok(fs.existsSync(file), `${item.background} missing`)
    assert.ok(fs.statSync(file).size < 2 * 1024 * 1024, `${item.background} exceeds 2 MiB`)
  }
  assert.ok(fs.existsSync(path.join(root, "LICENSE")))
})

test("README documents custom backgrounds, independent animation and rollback", () => {
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8")
  assert.match(readme, /自定义背景|custom background/i)
  assert.match(readme, /动画|animation/i)
  assert.match(readme, /回退|卸载|rollback|uninstall/i)
})
