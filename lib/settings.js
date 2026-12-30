const backgroundDirectory = require("./background-directory")
const mascotConfig = require("./mascot-config")

const PRESET_IDS = ["sakura-night", "neon-rain", "aurora"]
const BACKGROUND_IDS = [...PRESET_IDS, "custom"]

const DEFAULTS = Object.freeze({
  enabled: true,
  preset: "sakura-night",
  background: "sakura-night",
  brightness: 0.82,
  blur: 0,
  dim: 0.25,
  density: 0.35,
  speed: 0.55,
  glow: 0.6,
  flow: false,
  performance: false,
  reducedMotion: false,
  paused: false,
  mascot: true,
  mascotName: "",
  mascotMoods: mascotConfig.defaultMoods(),
  zoom: 1,
  panX: 0.5,
  panY: 0.5,
  fitMode: "cover",
  particleKind: "auto",
  autoFilter: true,
  backgroundDir: "",
})

const FIT_MODES = ["cover", "fit", "stretch"]
const PARTICLE_KINDS = ["auto", "sakura", "rain", "aurora"]

function number(value, fallback, min, max) {
  const parsed = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function boolean(value, fallback) {
  if (typeof value === "boolean") return value
  if (value === 1 || value === "1" || value === "true" || value === "yes") return true
  if (value === 0 || value === "0" || value === "false" || value === null || value === "") return false
  return fallback
}

function directory(value) {
  if (typeof value !== "string") return ""
  const clean = backgroundDirectory.normalizeDirectory(value)
  return backgroundDirectory.isAbsoluteDirectory(clean) ? clean : ""
}

function defaults() {
  return { ...DEFAULTS, mascotMoods: mascotConfig.defaultMoods() }
}

function normalize(value) {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value : {}
  const preset = PRESET_IDS.includes(input.preset) ? input.preset : DEFAULTS.preset
  const background = BACKGROUND_IDS.includes(input.background) ? input.background : preset
  return {
    enabled: boolean(input.enabled, DEFAULTS.enabled),
    preset,
    background,
    brightness: number(input.brightness, DEFAULTS.brightness, 0, 1),
    blur: number(input.blur, DEFAULTS.blur, 0, 1),
    dim: number(input.dim, DEFAULTS.dim, 0, 1),
    density: number(input.density, DEFAULTS.density, 0, 1),
    speed: number(input.speed, DEFAULTS.speed, 0, 2),
    glow: number(input.glow, DEFAULTS.glow, 0, 1),
    flow: boolean(input.flow, DEFAULTS.flow),
    performance: boolean(input.performance, DEFAULTS.performance),
    reducedMotion: boolean(input.reducedMotion, DEFAULTS.reducedMotion),
    paused: boolean(input.paused, DEFAULTS.paused),
    mascot: boolean(input.mascot, DEFAULTS.mascot),
    mascotName: mascotConfig.normalizeName(input.mascotName),
    mascotMoods: mascotConfig.normalizeMoods(input.mascotMoods),
    zoom: number(input.zoom, DEFAULTS.zoom, 1, 3),
    panX: number(input.panX, DEFAULTS.panX, 0, 1),
    panY: number(input.panY, DEFAULTS.panY, 0, 1),
    fitMode: FIT_MODES.includes(input.fitMode) ? input.fitMode : DEFAULTS.fitMode,
    particleKind: PARTICLE_KINDS.includes(input.particleKind) ? input.particleKind : DEFAULTS.particleKind,
    autoFilter: boolean(input.autoFilter, DEFAULTS.autoFilter),
    backgroundDir: directory(input.backgroundDir),
  }
}

function mergePatch(base, patch) {
  const input = patch && typeof patch === "object" ? patch : {}
  return normalize({ ...(base && typeof base === "object" ? base : {}), ...input })
}

module.exports = { defaults, normalize, mergePatch, presetIds: [...PRESET_IDS], backgroundIds: [...BACKGROUND_IDS] }
