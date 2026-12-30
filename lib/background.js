const settings = require("./settings")
const presets = require("./presets")
const framing = require("./framing")

function params(value, _legacyPreset, hasCustom = false, imageSize) {
  const current = settings.normalize(value)
  if (!current.enabled) return { enabled: false, shaderEnabled: false, custom: false, texture: null, uniforms: [], clock: false }
  const useCustom = current.background === "custom" && hasCustom
  const source = current.background === "custom" ? "sakura-night" : current.background
  const imgW = imageSize && Number(imageSize.width) > 0 ? Number(imageSize.width) : 16
  const imgH = imageSize && Number(imageSize.height) > 0 ? Number(imageSize.height) : 9
  return {
    enabled: true,
    shaderEnabled: true,
    custom: useCustom,
    texture: useCustom ? "custom" : presets.get(source).background,
    uniforms: [
      current.dim,
      current.glow,
      current.brightness,
      current.blur,
      0, 0, 0, 0,
      current.zoom,
      current.panX,
      current.panY,
      framing.fitModeIndex(current.fitMode),
      imgW,
      imgH,
      0, // viewport aspect (index 14, p3.z) — filled by setViewport when known
      0,
    ],
    clock: false,
    brightness: current.brightness,
    blur: current.blur,
  }
}

function shaderKey(value, hasCustom = false) {
  const current = settings.normalize(value)
  const next = params(current, undefined, hasCustom)
  return JSON.stringify([next.enabled, next.shaderEnabled, next.texture, next.clock])
}

function create(ctx, initial) {
  const Images = ctx.GetService("Images")
  const Shaders = ctx.GetService("Shaders")

  // Persistent GPU resources: compiled once per plugin half lifetime, never torn down
  // during preset/settings changes (recompiling per apply caused pending-unshaded flashes).
  let shader = null
  let uniforms = null
  const imageBySrc = new Map()

  let contribution = null
  let currentImageHandle
  let pendingImage
  let currentImageSize
  let builtKey = ""
  let builtImageStatus = ""
  let lastUniforms = []
  let vpWidth = 0
  let vpHeight = 0
  let lastSettings = settings.normalize(initial)

  let customImage
  let activeCustomImage

  function releaseImage(handle) {
    if (handle && Images && typeof Images.Release === "function") {
      try {
        Images.Release(handle)
      } catch {
        // Ignore already-released handles on teardown.
      }
    }
  }

  function ensureShader() {
    if (!shader) shader = Shaders.Load("shaders/background.wgsl")
    return shader
  }

  function ensureUniforms(initialValues) {
    if (!uniforms && Shaders.Uniforms) uniforms = Shaders.Uniforms(initialValues)
    return uniforms
  }

  function updateUniforms(nextUniforms) {
    if (lastUniforms.length === nextUniforms.length && lastUniforms.every((n, i) => n === nextUniforms[i])) return
    lastUniforms = nextUniforms
    if (uniforms && Shaders.SetUniforms) Shaders.SetUniforms(uniforms, nextUniforms)
  }

  function withViewportAspect(uniformList) {
    const copy = uniformList.slice()
    while (copy.length < 16) copy.push(0)
    copy[14] = vpWidth > 0 && vpHeight > 0 ? vpWidth / vpHeight : 0
    return copy
  }

  function readState(target) {
    if (!target || !Images || typeof Images.State !== "function") return { status: "loaded" }
    try {
      const state = Images.State(target)
      if (!state) return { status: "loaded" }
      return { status: state.status || "loaded", width: state.width, height: state.height }
    } catch {
      return { status: "loaded" }
    }
  }

  function withdrawContribution() {
    const old = contribution
    contribution = undefined
    if (old && typeof old.Withdraw === "function") old.Withdraw()
  }

  function apply(value) {
    const current = settings.normalize(value || lastSettings)
    lastSettings = current
    const hasCustom = Boolean(customImage)
    const early = params(current, undefined, hasCustom)

    if (!early.enabled || !early.shaderEnabled) {
      withdrawContribution()
      builtKey = ""
      currentImageHandle = undefined
      pendingImage = undefined
      builtImageStatus = ""
      return { mode: early.enabled ? "theme-only" : "disabled" }
    }

    let imageHandle
    if (early.custom) {
      imageHandle = customImage
    } else {
      imageHandle = imageBySrc.get(early.texture)
      if (!imageHandle && Images && Images.Load) {
        imageHandle = Images.Load(early.texture, { maxSize: 2560 })
        if (imageHandle) imageBySrc.set(early.texture, imageHandle)
      }
    }

    const st = readState(imageHandle)
    if (contribution && builtImageStatus === "loaded" && imageHandle && imageHandle !== currentImageHandle && st.status !== "loaded") {
      pendingImage = imageHandle
      const retained = params(current, undefined, hasCustom, currentImageSize)
      updateUniforms(withViewportAspect(retained.uniforms))
      return { mode: "shader", reused: true, clock: retained.clock }
    }
    pendingImage = undefined
    if (st.width && st.height) currentImageSize = { width: st.width, height: st.height }
    else if (!currentImageSize || currentImageHandle !== imageHandle) currentImageSize = undefined

    const next = params(current, undefined, hasCustom, currentImageSize)
    const shaderId = ensureShader()
    const uniformBlock = ensureUniforms(withViewportAspect(next.uniforms))
    const key = shaderKey(current, hasCustom)
    const imageChanged = imageHandle !== currentImageHandle

    if (contribution && builtKey === key && !imageChanged) {
      updateUniforms(withViewportAspect(next.uniforms))
      if (!(builtImageStatus !== "loaded" && st.status === "loaded")) {
        return { mode: "shader", reused: true, clock: next.clock }
      }
    }

    if (!imageHandle || !shaderId) {
      withdrawContribution()
      builtKey = ""
      currentImageHandle = undefined
      builtImageStatus = ""
      return { mode: "theme-only" }
    }

    updateUniforms(withViewportAspect(next.uniforms))

    // Mount new contribution first, then withdraw old: active shader count never drops
    // to zero mid-batch, and the shader_id is already compiled so no pending-unshaded frame.
    const previousContribution = contribution
    const nextContribution = Shaders.SetWindowShader("window", {
      shader: shaderId,
      uniformId: uniforms || undefined,
      uniforms: uniforms ? undefined : withViewportAspect(next.uniforms),
      textures: [{ image: imageHandle, fit: "stretch" }],
      clock: next.clock,
      pending: "unshaded",
      order: 10,
    })
    contribution = nextContribution
    if (previousContribution && typeof previousContribution.Withdraw === "function") previousContribution.Withdraw()

    builtKey = key
    currentImageHandle = imageHandle
    builtImageStatus = st.status

    const previousCustom = activeCustomImage
    activeCustomImage = next.custom ? imageHandle : activeCustomImage
    if (previousCustom && previousCustom !== imageHandle && previousCustom !== customImage) {
      releaseImage(previousCustom)
      if (activeCustomImage === previousCustom) activeCustomImage = undefined
    }

    return { mode: "shader", reused: false, clock: next.clock, custom: next.custom }
  }

  function setCustomImage(nextImage) {
    const previous = customImage
    customImage = nextImage || undefined
    if (previous !== customImage && previous !== activeCustomImage) releaseImage(previous)
  }

  function setViewport(width, height) {
    const w = Number(width) > 0 ? Number(width) : vpWidth
    const h = Number(height) > 0 ? Number(height) : vpHeight
    if (w === vpWidth && h === vpHeight) return false
    vpWidth = w
    vpHeight = h
    if (uniforms && lastUniforms.length > 0) updateUniforms(withViewportAspect(lastUniforms))
    return true
  }

  function uniformBlockId() {
    return uniforms || undefined
  }

  function imageSize() {
    return currentImageSize || { width: 16, height: 9 }
  }

  function needsRefresh() {
    if (!contribution || !currentImageHandle) return false
    if (pendingImage && readState(pendingImage).status === "loaded") return true
    const state = readState(currentImageHandle)
    return state.status === "loaded" && (builtImageStatus !== "loaded" ||
      (state.width > 0 && state.height > 0 &&
        (!currentImageSize || currentImageSize.width !== state.width || currentImageSize.height !== state.height)))
  }

  function refresh() {
    if (!contribution || !needsRefresh()) return false
    apply(lastSettings)
    return true
  }

  function imageStatus() {
    const status = currentImageHandle ? readState(currentImageHandle).status : "none"
    return pendingImage ? `${status}:${readState(pendingImage).status}` : status
  }

  function textureHandle() {
    return currentImageHandle
  }

  function dispose() {
    withdrawContribution()
    builtKey = ""
    builtImageStatus = ""
    currentImageHandle = undefined
    pendingImage = undefined
  }

  function destroy() {
    dispose()
    if (uniforms) Shaders.ReleaseUniforms(uniforms)
    uniforms = null
    if (shader) Shaders.Release(shader)
    shader = null
    imageBySrc.clear()
    releaseImage(activeCustomImage)
    if (customImage !== activeCustomImage) releaseImage(customImage)
    activeCustomImage = undefined
    customImage = undefined
  }

  return {
    apply,
    dispose,
    destroy,
    params,
    setCustomImage,
    setViewport,
    uniformBlockId,
    imageSize,
    geometry: () => currentImageSize && vpWidth > 0 && vpHeight > 0
      ? { image: currentImageSize, width: vpWidth, height: vpHeight }
      : undefined,
    textureHandle,
    imageStatus,
    needsRefresh,
    refresh,
  }
}

module.exports = { create, params, shaderKey }
