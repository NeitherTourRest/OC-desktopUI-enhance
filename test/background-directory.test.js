const test = require("node:test")
const assert = require("node:assert/strict")
const directory = require("../lib/background-directory")

const W = (...parts) => "X:" + "\\" + parts.join("\\")
const P = (...parts) => "/" + parts.join("/")

test("normalizes absolute directory paths and rejects relative or invalid ones", () => {
  const walls = W("Pictures", "walls")
  assert.equal(directory.normalizeDirectory(`  "${walls}\\"  `), walls)
  assert.equal(directory.normalizeDirectory("X:/pictures/"), "X:/pictures")
  assert.equal(directory.normalizeDirectory("X:" + "\\"), "X:" + "\\")
  assert.equal(directory.normalizeDirectory("/"), "/")
  assert.equal(directory.normalizeDirectory("  "), "")
  assert.equal(directory.isAbsoluteDirectory(walls), true)
  assert.equal(directory.isAbsoluteDirectory("X:/pictures"), true)
  assert.equal(directory.isAbsoluteDirectory("\\\\" + "server" + "\\" + "share" + "\\pictures"), true)
  assert.equal(directory.isAbsoluteDirectory(P("opt", "pictures")), true)
  assert.equal(directory.isAbsoluteDirectory("backgrounds"), false)
  assert.equal(directory.isAbsoluteDirectory("../pictures"), false)
  assert.equal(directory.isAbsoluteDirectory("./backgrounds"), false)
  assert.equal(directory.isAbsoluteDirectory(""), false)
  assert.equal(directory.isAbsoluteDirectory(walls + "\n" + "line"), false)
})

test("check requires an absolute directory before touching the host", async () => {
  let called = false
  const d = directory.create({
    platform: "windows",
    Process: { RunAsync: async () => { called = true; return { ok: true, stdout: "{}" } } },
  })
  const unset = await d.check("")
  assert.equal(unset.ok, false)
  assert.equal(unset.code, "unset")
  assert.match(unset.message, /必须填写/)
  const relative = await d.check("backgrounds")
  assert.equal(relative.ok, false)
  assert.equal(relative.code, "relative")
  assert.match(relative.message, /绝对目录/)
  assert.equal(called, false, "relative paths must never be passed to the shell")
})

test("windows check opens the base directory through PowerShell and lists images", async () => {
  const pics = W("pics")
  const calls = []
  const Process = {
    RunAsync: async (spec) => {
      calls.push(spec)
      return {
        ok: true,
        stdout: "\uFEFF" + JSON.stringify({
          ok: true,
          code: "ok",
          images: [
            { name: "z.jpg", path: W("pics", "z.jpg"), size: 2 },
            { name: "notes.txt", path: W("pics", "notes.txt"), size: 3 },
            { name: "a.png", path: W("pics", "a.png"), size: 1 },
          ],
        }),
      }
    },
  }
  const result = await directory.create({ platform: "windows", Process }).check(pics + "\\")
  assert.equal(calls.length, 1)
  assert.equal(calls[0].program, "powershell.exe")
  assert.ok(calls[0].args.includes("-EncodedCommand"))
  const script = Buffer.from(calls[0].args[calls[0].args.length - 1], "base64").toString("utf16le")
  assert.match(script, /Test-Path -LiteralPath/)
  assert.equal(calls[0].env.ANIME_UI_DIR, pics)
  assert.equal(result.ok, true)
  assert.deepEqual(result.images.map((item) => item.name), ["a.png", "z.jpg"])
  assert.equal(result.images[0].path, W("pics", "a.png"))
})

test("check reports missing directories and missing Process permission calmly", async () => {
  const missing = await directory.create({
    platform: "windows",
    Process: { RunAsync: async () => ({ ok: true, stdout: '{"ok":false,"code":"missing","message":"no such directory","images":[]}' }) },
  }).check(W("missing"))
  assert.equal(missing.ok, false)
  assert.equal(missing.code, "missing")
  assert.deepEqual(missing.images, [])

  const noProcess = await directory.create({ platform: "windows" }).check(W("pics"))
  assert.equal(noProcess.ok, false)
  assert.equal(noProcess.code, "error")
  assert.match(noProcess.message, /Process/)
})

test("platform is read from the host's App.Platform value property", async () => {
  const pics = W("pics")
  const calls = []
  const App = { Platform: "windows", TempDir: () => W("temp") }
  const d = directory.create({
    App,
    Process: {
      RunAsync: async (spec) => {
        calls.push(spec)
        return { ok: true, stdout: '{"ok":true,"code":"ok","images":[]}' }
      },
    },
  })
  assert.equal(d.platformKind(), "windows")
  const result = await d.check(pics)
  assert.equal(result.ok, true)
  assert.equal(calls[0].program, "powershell.exe")
  assert.equal(directory.create({ App: { Platform: "web" } }).platformKind(), "unsupported")
})

test("pick opens the base directory and returns the chosen image path", async () => {
  const pics = W("pics")
  const chosenPath = W("pics", "chosen.jpg")
  const calls = []
  const Process = {
    RunAsync: async (spec) => {
      calls.push(spec)
      return { ok: true, stdout: JSON.stringify({ ok: true, code: "picked", path: chosenPath }) }
    },
  }
  const d = directory.create({ platform: "windows", Process })
  const picked = await d.pick(pics)
  assert.equal(picked.ok, true)
  assert.equal(picked.path, chosenPath)
  assert.equal(calls[0].env.ANIME_UI_DIR, pics)
  const script = Buffer.from(calls[0].args[calls[0].args.length - 1], "base64").toString("utf16le")
  assert.match(script, /InitialDirectory/)
  assert.match(script, /OpenFileDialog/)

  const cancelled = await directory.create({
    platform: "windows",
    Process: { RunAsync: async () => ({ ok: true, stdout: '{"ok":false,"code":"cancelled"}' }) },
  }).pick(pics)
  assert.equal(cancelled.ok, false)
  assert.equal(cancelled.code, "cancelled")

  const unsupported = await directory.create({ platform: "windows" }).pick(pics)
  assert.equal(unsupported.ok, false)
  assert.equal(unsupported.code, "unsupported")
})

test("readImageBytes copies the chosen file into plugin temp storage and cleans it up", async () => {
  const tempDir = W("plugin-temp")
  const source = W("pics", "wall.png")
  const calls = []
  const reads = []
  const deletes = []
  const bytes = new Uint8Array([137, 80, 78, 71])
  const Process = {
    RunAsync: async (spec) => {
      calls.push(spec)
      return { ok: true, stdout: '{"ok":true,"code":"ok","message":""}' }
    },
  }
  const App = {
    Platform: () => "windows",
    TempDir: () => tempDir,
    ReadDataBytesAsync: async (rel, options) => {
      reads.push([rel, options])
      return bytes
    },
    DeleteDataFileAsync: async (rel, options) => {
      deletes.push([rel, options])
      return true
    },
  }
  const d = directory.create({ platform: "windows", Process, App, maxBytes: 100 })
  const result = await d.readImageBytes(source)
  assert.equal(result, bytes)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].env.ANIME_UI_SRC, source)
  assert.ok(calls[0].env.ANIME_UI_DST.startsWith(tempDir + "\\pick-"))
  assert.ok(calls[0].env.ANIME_UI_DST.endsWith(".bin"))
  assert.equal(calls[0].env.ANIME_UI_MAX, "100")
  assert.equal(reads.length, 1)
  assert.deepEqual(reads[0][1], { temp: true })
  assert.equal(deletes.length, 1)
  assert.equal(deletes[0][0], reads[0][0])
  assert.deepEqual(deletes[0][1], { temp: true })

  const tooLarge = await directory.create({
    platform: "windows",
    App,
    Process: { RunAsync: async () => ({ ok: true, stdout: '{"ok":false,"code":"size","message":"file is too large"}' }) },
  }).readImageBytes(W("pics", "huge.png"))
  assert.deepEqual(tooLarge, { tooLarge: true })

  assert.equal(await d.readImageBytes("relative.png"), null)
})

test("posix check and pick use the custom base directory without the workspace", async () => {
  const posixDir = P("opt", "pictures")
  const pickedPath = P("opt", "pictures", "wall.jpg")
  const calls = []
  const Process = {
    RunAsync: async (spec) => {
      calls.push(spec)
      if (spec.program === "/bin/sh") return { ok: true, stdout: '{"ok":true,"code":"ok","images":[]}' }
      return { ok: true, stdout: pickedPath + "\n" }
    },
  }
  const d = directory.create({ platform: "linux", Process })
  const checked = await d.check(posixDir)
  assert.equal(checked.ok, true)
  const picked = await d.pick(posixDir)
  assert.equal(picked.ok, true)
  assert.equal(picked.path, pickedPath)
  assert.equal(calls[1].program, "zenity")
  assert.ok(calls[1].args.includes("--filename=" + posixDir + "/"))
})
