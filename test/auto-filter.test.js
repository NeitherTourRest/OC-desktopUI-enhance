const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const autoFilter = require("../lib/auto-filter")
const zlib = require("node:zlib")

function makeSolidRgba(width, height, r, g, b) {
  const out = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i += 1) {
    out[i * 4] = r
    out[i * 4 + 1] = g
    out[i * 4 + 2] = b
    out[i * 4 + 3] = 255
  }
  return out
}

test("computeFilterFromPixels (sync) dims bright images more and keeps dark images visible", () => {
  const dark = autoFilter.computeFilterFromPixels(makeSolidRgba(80, 60, 28, 24, 40), 80, 60)
  const bright = autoFilter.computeFilterFromPixels(makeSolidRgba(80, 60, 235, 232, 238), 80, 60)

  assert.deepEqual(Object.keys(dark).sort(), ["blur", "brightness", "dim", "glow"])
  assert.ok(bright.dim > dark.dim, `bright image needs higher dim (${bright.dim}) than dark image (${dark.dim})`)
  assert.ok(dark.dim < 0.2, `dark image dim should stay gentle (<0.2), got ${dark.dim}`)
  assert.ok(dark.brightness >= bright.brightness, "dark image gets equal or higher brightness boost")
  for (const patch of [dark, bright]) {
    for (const key of ["dim", "brightness", "blur", "glow"]) {
      assert.ok(patch[key] >= 0 && patch[key] <= 1 && Number.isFinite(patch[key]), `${key} in 0..1`)
    }
  }
})

test("computeFilterFromPixels gives noisy high-detail images slightly more blur than smooth gradients", () => {
  const W = 80, H = 60
  const smooth = new Uint8Array(W * H * 4)
  const checker = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const i = (y * W + x) * 4
      const g = Math.round(60 + (x / W) * 40) // smooth dark gradient
      smooth[i] = g; smooth[i + 1] = g; smooth[i + 2] = g; smooth[i + 3] = 255
      const c = (x + y) % 2 === 0 ? 230 : 30 // checkerboard detail
      checker[i] = c; checker[i + 1] = c; checker[i + 2] = c; checker[i + 3] = 255
    }
  }
  const smoothF = autoFilter.computeFilterFromPixels(smooth, W, H)
  const noisyF = autoFilter.computeFilterFromPixels(checker, W, H)
  assert.ok(noisyF.blur > smoothF.blur, `noisy blur (${noisyF.blur}) > smooth blur (${smoothF.blur})`)
  assert.ok(noisyF.blur <= 0.2)
})

function buildTestPng(width, height, rgbaRows) {
  // Minimal PNG encoder for test using vendored fflate zlibSync
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc32 = (bytes) => {
    let c = 0xffffffff
    for (let i = 0; i < bytes.length; i += 1) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length)
    const dv = new DataView(out.buffer)
    dv.setUint32(0, data.length)
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
    return out
  }
  const ihdr = new Uint8Array(13)
  const dv = new DataView(ihdr.buffer)
  dv.setUint32(0, width)
  dv.setUint32(4, height)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const raw = new Uint8Array(height * (1 + width * 4))
  for (let y = 0; y < height; y += 1) {
    raw[y * (1 + width * 4)] = 0
    raw.set(rgbaRows.subarray(y * width * 4, (y + 1) * width * 4), y * (1 + width * 4) + 1)
  }
  const idat = new Uint8Array(zlib.deflateSync(Buffer.from(raw)))
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", new Uint8Array(0)),
  ]
  const total = parts.reduce((a, p) => a + p.length, 0)
  const png = new Uint8Array(total)
  let off = 0
  for (const p of parts) { png.set(p, off); off += p.length }
  return png
}

test("decodePixels decodes RGBA PNG via pure JS inflate and JPEG without Buffer", async () => {
  const pixels = new Uint8Array([
    255, 0, 0, 255,   0, 255, 0, 255,
    0, 0, 255, 255,   255, 255, 255, 128,
  ])
  const png = buildTestPng(2, 2, pixels)
  const decoded = await autoFilter.decodePixels(png)
  assert.ok(decoded, "PNG decoded")
  assert.equal(decoded.width, 2)
  assert.equal(decoded.height, 2)
  assert.deepEqual(Array.from(decoded.data.slice(0, 16)), Array.from(pixels))

  const jpg = new Uint8Array(fs.readFileSync(path.join(__dirname, "..", "assets", "sakura-night.jpg")))
  const dj = await autoFilter.decodePixels(jpg, { statsMaxDim: 96 })
  assert.ok(dj, "JPEG decoded")
  assert.ok(dj.width <= 96 && dj.height <= 96 && dj.width > 0 && dj.height > 0, "JPEG downsampled for fast stats")
  assert.equal(dj.data.length, dj.width * dj.height * 4)
  const fullDj = await autoFilter.decodePixels(jpg, { statsMaxDim: 2048, allowFullRes: true })
  assert.equal(fullDj.width, 1360)
  assert.equal(fullDj.height, 768)

  assert.equal(await autoFilter.decodePixels(new Uint8Array([1, 2, 3, 4])), null, "garbage bytes return null instead of throwing")
})

function makeControllerEnv(initialSettings) {
  const customImage = require("../lib/custom-image")
  const background = require("../lib/background")
  const settings = require("../lib/settings")
  let current = settings.normalize(initialSettings)
  let savedBytes = null
  const files = {
    "fixtures/dark.png": buildTestPng(32, 32, makeSolidRgba(32, 32, 28, 24, 40)),
    "fixtures/bright.png": buildTestPng(32, 32, makeSolidRgba(32, 32, 238, 236, 240)),
  }
  const hostStates = new Map()
  const pixelsReady = new Set(["builtin"])
  let nextId = 300
  const Images = {
    FromEncoded() {
      nextId += 1
      hostStates.set(nextId, "loaded")
      pixelsReady.add(nextId)
      return nextId
    },
    Load() { return "builtin" },
    State(id) { return { status: hostStates.get(id) || "loaded", width: 32, height: 32, error: undefined } },
    Release() {},
  }
  const Shaders = {
    Load: () => "sh",
    Release: () => true,
    Uniforms: () => "uf",
    ReleaseUniforms: () => true,
    SetUniforms: () => true,
    SetWindowShader: () => ({ Withdraw() {} }),
  }
  const ctx = { GetService: (n) => (n === "Images" ? Images : n === "Shaders" ? Shaders : undefined) }
  const layer = background.create(ctx, current)
  layer.apply(current)
  const toasts = []
  const ctrl = customImage.create({
    Images,
    App: {
      ReadDataBytesAsync: async () => savedBytes,
      WriteDataFileAsync: async (_name, bytes) => { savedBytes = bytes },
      DeleteDataFileAsync: async () => { savedBytes = null },
    },
    Workspace: { ReadBytesAsync: async (file) => files[file] },
    System: {},
    Toast: { Show: (t) => toasts.push(t) },
    background: layer,
    getSettings: () => current,
    applySettings: (next) => { current = settings.normalize(next); layer.apply(current); return current },
    waitSeconds: async () => {},
  })
  return { ctrl, settings: () => current, toasts }
}

test("loading and replacing file backgrounds preserves filter and animation settings with legacy autoFilter enabled", async () => {
  const env = makeControllerEnv({
    autoFilter: true, dim: 0.77, blur: 0.24, brightness: 0.39, glow: 0.42, density: 0.71, speed: 1.2,
  })
  const expected = { ...env.settings(), background: "custom" }

  assert.equal((await env.ctrl.loadPath("fixtures/dark.png")).ok, true)
  assert.deepEqual(env.settings(), expected)
  const darkHandle = env.ctrl.currentImage()
  assert.equal((await env.ctrl.loadPath("fixtures/bright.png")).ok, true)
  assert.notEqual(env.ctrl.currentImage(), darkHandle)
  assert.deepEqual(env.settings(), expected)
})

test("explicit recompute analyzes the active file with legacy autoFilter disabled", async () => {
  const env = makeControllerEnv({ autoFilter: false })
  assert.equal((await env.ctrl.loadPath("fixtures/dark.png")).ok, true)
  const dark = await env.ctrl.recomputeAutoFilter()
  assert.equal(dark.ok, true)
  assert.equal(dark.fallback, false)
  assert.ok(env.settings().dim < 0.2)

  assert.equal((await env.ctrl.loadPath("fixtures/bright.png")).ok, true)
  const bright = await env.ctrl.recomputeAutoFilter()
  assert.equal(bright.ok, true)
  assert.equal(bright.fallback, false)
  assert.ok(env.settings().dim > 0.3)
})

test("memory budget guards: oversized bytes and huge PNG dimensions never decode or OOM", async () => {
  const maxBytes = autoFilter.MAX_DECODE_BYTES
  assert.ok(maxBytes > 0 && maxBytes <= 4 * 1024 * 1024, `MAX_DECODE_BYTES must be <=4MiB for 64MiB VM heap, got ${maxBytes}`)

  const hugeBuf = new Uint8Array(maxBytes + 1024)
  hugeBuf[0] = 0xff
  hugeBuf[1] = 0xd8
  assert.equal(await autoFilter.decodePixels(hugeBuf), null, "bytes over MAX_DECODE_BYTES return null without decoding")

  // PNG header claiming 8000x8000 (64MP) must be rejected by pixel cap before inflate
  const hdrPng = new Uint8Array(64)
  hdrPng.set([137, 80, 78, 71, 13, 10, 26, 10], 0)
  const dv = new DataView(hdrPng.buffer)
  dv.setUint32(8, 13)
  hdrPng.set([73, 72, 68, 82], 12) // IHDR
  dv.setUint32(16, 8000)
  dv.setUint32(20, 8000)
  hdrPng[24] = 8; hdrPng[25] = 6
  assert.equal(await autoFilter.decodePixels(hdrPng), null, "huge PNG dimensions rejected by pixel budget")

  assert.equal(await autoFilter.computeFilterFromBytes(hugeBuf), null, "computeFilterFromBytes returns null on oversize instead of allocating")
})

test("large custom image preserves filters until explicit recompute applies the soft fallback", async () => {
  const maxBytes = autoFilter.MAX_DECODE_BYTES
  const bigPng = new Uint8Array(maxBytes + 2048) // fake oversize file bytes (only header bytes used in fake Images mock)
  bigPng[0] = 0x89; bigPng[1] = 0x50
  const filters = require("../lib/filters")
  const soft = filters.patchFor("soft")

  const customImage = require("../lib/custom-image")
  const background = require("../lib/background")
  const settings = require("../lib/settings")
  let current = settings.normalize({ autoFilter: true })
  const Images = {
    FromEncoded: () => 901,
    Load: () => "builtin",
    State: () => ({ status: "loaded", width: 5000, height: 3500, error: undefined }),
    Release() {},
  }
  const Shaders = { Load: () => "s", Release: () => true, Uniforms: () => "u", ReleaseUniforms: () => true, SetUniforms: () => true, SetWindowShader: () => ({ Withdraw() {} }) }
  const ctx = { GetService: (n) => (n === "Images" ? Images : n === "Shaders" ? Shaders : undefined) }
  const layer = background.create(ctx, current)
  const ctrl = customImage.create({
    Images,
    App: { WriteDataFileAsync: async () => ({ ok: true }), ReadDataBytesAsync: async () => bigPng, DeleteDataFileAsync: async () => true },
    Workspace: { ReadBytesAsync: async () => bigPng },
    System: {},
    Toast: { Show() {} },
    background: layer,
    getSettings: () => current,
    applySettings: (next) => { current = settings.normalize(next); layer.apply(current); return current },
    waitSeconds: async () => {},
  })

  const res = await ctrl.loadPath("fixtures/huge-photo.png")
  assert.equal(res.ok, true)
  assert.equal(current.background, "custom")
  assert.equal(current.dim, 0.25)
  assert.equal(current.blur, 0)
  assert.deepEqual(await ctrl.recomputeAutoFilter(), { ok: true, filter: soft, fallback: true })
  for (const [key, value] of Object.entries(soft)) assert.equal(current[key], value)
})
