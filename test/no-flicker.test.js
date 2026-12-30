const test = require("node:test")
const assert = require("node:assert/strict")
const background = require("../lib/background")
const settings = require("../lib/settings")

function hostSim() {
  const counts = { shaderLoad: 0, shaderRelease: 0, uniformAlloc: 0, uniformRelease: 0, imgLoad: 0, imgRelease: 0, withdraw: 0, setWindowShader: 0 }
  const images = new Map()
  let nextImg = 10
  let activeWindowShaders = 0

  const Images = {
    Load(src) {
      counts.imgLoad += 1
      for (const [id, rec] of images) {
        if (rec.src === src) return id
      }
      const id = ++nextImg
      images.set(id, { src, status: "loading" })
      return id
    },
    Release(id) {
      counts.imgRelease += 1
      images.delete(id)
    },
    State(id) {
      const rec = images.get(id)
      return { status: rec ? rec.status : "failed", width: 10, height: 10, error: undefined }
    },
  }

  const Shaders = {
    Load() {
      counts.shaderLoad += 1
      return "wgpu-compiled-shader"
    },
    Release() {
      counts.shaderRelease += 1
      return true
    },
    Uniforms() {
      counts.uniformAlloc += 1
      return "uf-block"
    },
    ReleaseUniforms() {
      counts.uniformRelease += 1
      return true
    },
    SetUniforms() {
      return true
    },
    SetWindowShader(_t, spec) {
      counts.setWindowShader += 1
      activeWindowShaders += 1
      let withdrawn = false
      return {
        Withdraw() {
          if (!withdrawn) {
            withdrawn = true
            activeWindowShaders = Math.max(0, activeWindowShaders - 1)
            counts.withdraw += 1
          }
        },
      }
    },
  }

  return {
    ctx: { GetService: (n) => (n === "Images" ? Images : n === "Shaders" ? Shaders : undefined) },
    counts,
    activeWindowShaders: () => activeWindowShaders,
    markAllLoaded() {
      for (const rec of images.values()) rec.status = "loaded"
    },
    currentImageState: (id) => (images.get(id) ? images.get(id).status : "missing"),
  }
}

test("built-in image handles are never Released on apply, preset switch, refresh or dispose", () => {
  const h = hostSim()
  const layer = background.create(h.ctx, settings.defaults())
  layer.apply(settings.defaults())
  layer.apply({ ...settings.defaults(), dim: 0.5, brightness: 0.7 })
  layer.apply({ ...settings.defaults(), preset: "neon-rain", background: "neon-rain" })
  layer.refresh()
  layer.dispose()

  assert.equal(h.counts.imgRelease, 0, "never call Images.Release on cached preset images")
})

test("shader WGSL and uniform block are compiled/allocated once and reused across settings changes and refresh", () => {
  const h = hostSim()
  const layer = background.create(h.ctx, settings.defaults())
  layer.apply(settings.defaults())
  layer.apply({ ...settings.defaults(), dim: 0.4, preset: "aurora", background: "aurora" })
  layer.refresh()

  assert.equal(h.counts.shaderLoad, 1, "must compile WGSL once instead of recompiling on every change")
  assert.equal(h.counts.shaderRelease, 0, "must not release compiled WGSL during normal apply/refresh")
  assert.ok(h.counts.uniformAlloc <= 1, "reuse one uniform block")
  assert.equal(h.counts.uniformRelease, 0)
})

test("layer keeps one live window shader contribution active across rebuilds (no unshaded gap)", () => {
  const h = hostSim()
  const layer = background.create(h.ctx, settings.defaults())
  layer.apply(settings.defaults())
  assert.equal(h.activeWindowShaders(), 1)

  layer.apply({ ...settings.defaults(), preset: "aurora", background: "aurora" })
  assert.equal(h.activeWindowShaders(), 1, "old contribution withdrawn only after new one is active")

  layer.refresh()
  assert.equal(h.activeWindowShaders(), 1, "refresh swaps contribution without leaving zero active shaders")

  layer.dispose()
  assert.equal(h.activeWindowShaders(), 0)
})

test("needsRefresh is false while image loads and becomes true exactly once after it loads", () => {
  const h = hostSim()
  const layer = background.create(h.ctx, settings.defaults())
  layer.apply(settings.defaults())

  assert.equal(layer.needsRefresh(), false, "nothing to refresh while texture is still loading")
  h.markAllLoaded()
  assert.equal(layer.needsRefresh(), true, "loaded image needs one rebind if it was loading at build time")

  layer.refresh()
  assert.equal(layer.needsRefresh(), false, "after rebind needsRefresh stays false (no refresh loop)")
  assert.equal(h.counts.imgLoad, 1, "refresh reuses already-cached image handle without re-fetching")
})

test("switching images retains the visible texture until the replacement is ready", () => {
  const h = hostSim()
  const layer = background.create(h.ctx, settings.defaults())
  layer.apply(settings.defaults())
  h.markAllLoaded()
  layer.refresh()
  const active = layer.textureHandle()
  const before = h.counts.setWindowShader
  layer.apply({ ...settings.defaults(), background: "neon-rain" })
  assert.equal(layer.textureHandle(), active)
  assert.equal(h.counts.setWindowShader, before)
  assert.equal(layer.needsRefresh(), false)
  h.markAllLoaded()
  assert.equal(layer.refresh(), true)
  assert.notEqual(layer.textureHandle(), active)
  assert.equal(h.activeWindowShaders(), 1)
})
