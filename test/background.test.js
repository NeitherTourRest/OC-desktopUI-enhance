const test = require("node:test")
const assert = require("node:assert/strict")
const background = require("../lib/background")
const presets = require("../lib/presets")
const settings = require("../lib/settings")

test("params maps settings and preset into packed vec4 shader uniforms", () => {
  const value = settings.normalize({ dim: 0.4, glow: 0.8, brightness: 0.5, blur: 0.2, speed: 1 })
  const params = background.params(value, presets.get("sakura-night"))
  // p0 = [dim, glow, brightness, blur], p1 = [tint.r, tint.g, tint.b, flow]
  assert.deepEqual(params.uniforms.slice(0, 4), [0.4, 0.8, 0.5, 0.2])
  assert.deepEqual(params.uniforms.slice(4, 7), [0, 0, 0])
  assert.equal(params.uniforms[7], 0)
  assert.equal(params.texture, "assets/sakura-night.jpg")
  assert.equal(params.clock, false)
})

test("animation flags never change background uniforms or the shader clock", () => {
  assert.deepEqual(background.params({ flow: true, paused: true, density: 1 }), background.params(settings.defaults()))
})

test("shaderKey ignores particle and framing-only settings but tracks shader structure settings", () => {
  const base = settings.defaults()
  assert.equal(background.shaderKey(base, false), background.shaderKey({ ...base, density: 0.9, mascot: false }, false))
  assert.equal(background.shaderKey(base, false), background.shaderKey({ ...base, dim: 0.4, zoom: 2, panX: 0.1, panY: 0.9, fitMode: "fit" }, false), "crop sliders must update uniforms only, never rebuild shader")
  assert.equal(background.shaderKey(base, false), background.shaderKey({ ...base, flow: true }, false))
  assert.notEqual(background.shaderKey({ ...base, background: "custom" }, false), background.shaderKey({ ...base, background: "custom" }, true))
})

test("params packs framing uniforms and image dimensions and uses stretch texture placement", () => {
  const value = settings.normalize({ zoom: 1.6, panX: 0.3, panY: 0.8, fitMode: "fit" })
  const p = background.params(value, presets.get("sakura-night"), false, { width: 800, height: 400 })
  assert.deepEqual(p.uniforms.slice(8, 14), [1.6, 0.3, 0.8, 1, 800, 400])

  const fitIdx = background.params(settings.normalize({ fitMode: "stretch" }), presets.get("sakura-night"), false).uniforms[11]
  assert.equal(fitIdx, 2)

  const { ctx, calls } = fakeBackgroundCtx()
  const layer = background.create(ctx, settings.defaults())
  layer.apply(settings.defaults())
  assert.equal(calls.lastFit, "stretch", "SetWindowShader uses stretch placement so WGSL owns exact crop math")
  assert.equal(typeof layer.uniformBlockId, "function")
  assert.equal(layer.uniformBlockId(), "uf-1")
})

test("params uses custom texture only when a custom image is available", () => {
  const value = settings.normalize({ background: "custom" })
  assert.equal(background.params(value, presets.get("sakura-night"), true).texture, "custom")
  assert.equal(background.params(value, presets.get("sakura-night"), false).texture, "assets/sakura-night.jpg")
})

test("legacy palette never affects the image or filter uniforms", () => {
  const value = { ...settings.defaults(), preset: "aurora", background: "neon-rain" }
  const result = background.params(value)
  assert.equal(result.texture, "assets/neon-rain.jpg")
  assert.deepEqual(result.uniforms, background.params({ ...value, preset: "sakura-night" }).uniforms)
  assert.equal(background.shaderKey(value), background.shaderKey({ ...value, preset: "sakura-night" }))
})

test("legacy performance and reduced motion flags never disable the background", () => {
  const value = settings.normalize({ reducedMotion: true })
  assert.equal(background.params(value, presets.get("sakura-night")).clock, false)
  const performance = settings.normalize({ performance: true })
  assert.equal(background.params(performance, presets.get("sakura-night")).clock, false)
  assert.equal(background.params(performance, presets.get("sakura-night")).shaderEnabled, true)
})

test("params reports a disabled background without a texture", () => {
  const value = settings.normalize({ enabled: false })
  const params = background.params(value, presets.get("sakura-night"))
  assert.equal(params.enabled, false)
  assert.equal(params.texture, null)
})

function fakeBackgroundCtx(options = {}) {
  const calls = { setShader: 0, releasedImages: [], loadedImages: [] }
  let activeSpec = null
  const imageStates = new Map()
  const bySrc = new Map()
  const Images = {
    Load: (src) => {
      calls.loadedImages.push(src)
      if (bySrc.has(src)) return bySrc.get(src)
      const id = `img:${src}`
      bySrc.set(src, id)
      imageStates.set(id, options.startLoading ? "loading" : "loaded")
      return id
    },
    State: (id) => ({ status: imageStates.get(id) || "loaded", width: 100, height: 100, error: undefined }),
    Release: (id) => {
      calls.releasedImages.push(id)
    },
  }
  const Shaders = {
    Load: () => "shader-1",
    Release: () => true,
    Uniforms: () => "uf-1",
    ReleaseUniforms: () => true,
    SetUniforms: () => true,
    SetWindowShader: (_t, spec) => {
      calls.setShader += 1
      calls.lastImage = spec.textures && spec.textures[0] && spec.textures[0].image
      calls.lastFit = spec.textures && spec.textures[0] && spec.textures[0].fit
      activeSpec = spec
      return {
        Withdraw: () => {
          if (activeSpec === spec) activeSpec = null
        },
      }
    },
  }
  const ctx = { GetService: (name) => (name === "Images" ? Images : name === "Shaders" ? Shaders : undefined) }
  return { ctx, calls, getActiveSpec: () => activeSpec, markLoaded: () => { for (const id of imageStates.keys()) imageStates.set(id, "loaded") } }
}

test("layer tracks image load readiness and refresh() rebinds texture once loaded", () => {
  const { ctx, calls, markLoaded } = fakeBackgroundCtx({ startLoading: true })
  const layer = background.create(ctx, settings.defaults())
  layer.apply(settings.defaults())

  assert.equal(typeof layer.textureHandle, "function")
  assert.ok(layer.textureHandle(), "textureHandle exposes the active shader image handle")
  assert.equal(layer.imageStatus(), "loading")
  assert.equal(layer.needsRefresh(), false, "needsRefresh stays false while texture is still decoding (prevents refresh loop)")

  markLoaded()
  assert.equal(layer.imageStatus(), "loaded", "imageStatus reads live Images.State for slot dep tracking")
  assert.equal(layer.needsRefresh(), true, "still needs refresh until contribution is rebuilt")

  const before = calls.setShader
  layer.refresh()
  assert.ok(calls.setShader > before, "refresh rebuilds SetWindowShader so resolve_texture_refs rebinds t_tex0")
  assert.equal(layer.needsRefresh(), false)
  assert.equal(layer.imageStatus(), "loaded")
})

test("setCustomImage records handle without applying until apply is called", () => {
  const { ctx, calls } = fakeBackgroundCtx()
  const layer = background.create(ctx, settings.defaults())
  layer.apply(settings.defaults())
  assert.equal(calls.setShader, 1)

  layer.setCustomImage(42)
  assert.equal(calls.setShader, 1, "setCustomImage alone must not trigger a shader rebuild")

  layer.apply({ ...settings.defaults(), background: "custom" })
  assert.equal(calls.setShader, 2, "one apply builds custom shader once")
})

test("layer releases a replaced custom texture handle after new contribution binds", () => {
  const { ctx, calls } = fakeBackgroundCtx()
  const layer = background.create(ctx, settings.defaults())
  layer.apply({ ...settings.defaults(), background: "custom" })
  layer.setCustomImage(501)
  layer.apply({ ...settings.defaults(), background: "custom" })
  assert.ok(!calls.releasedImages.includes(501), "must not release the texture currently in use")

  layer.setCustomImage(502)
  layer.apply({ ...settings.defaults(), background: "custom" })
  assert.equal(calls.lastImage, 502, "window shader must rebind t_tex0 to the new custom handle")
  assert.ok(calls.releasedImages.includes(501), "previous custom texture should be released once replaced")
  assert.ok(!calls.releasedImages.includes(502), "new custom texture must not be released")
})

test("late image dimensions update crop uniforms without rebuilding the shader", () => {
  const { ctx, calls } = fakeBackgroundCtx()
  const Images = ctx.GetService("Images")
  const Shaders = ctx.GetService("Shaders")
  let size = {}
  let uniforms
  Images.State = () => ({ status: "loaded", ...size })
  Shaders.SetUniforms = (_, next) => { uniforms = next }
  const layer = background.create(ctx, settings.defaults())
  layer.apply(settings.defaults())
  assert.deepEqual(uniforms.slice(12, 14), [16, 9])
  size = { width: 800, height: 1600 }
  assert.equal(layer.refresh(), true)
  assert.deepEqual(uniforms.slice(12, 14), [800, 1600])
  assert.equal(calls.setShader, 1)
  assert.equal(layer.refresh(), false)
})
