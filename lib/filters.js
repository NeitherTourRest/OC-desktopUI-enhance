const settings = require("./settings")

const PRESETS = [
  {
    id: "clear",
    label: "清晰原图",
    values: { dim: 0.16, brightness: 0.95, blur: 0, glow: 0.45 },
  },
  {
    id: "soft",
    label: "柔和奶油",
    values: { dim: 0.3, brightness: 0.88, blur: 0.14, glow: 0.6 },
  },
  {
    id: "night",
    label: "深邃夜读",
    values: { dim: 0.5, brightness: 0.8, blur: 0.06, glow: 0.4 },
  },
]

function list() {
  return PRESETS.map((p) => ({ id: p.id, label: p.label, values: { ...p.values } }))
}

function pickFilterKeys(source) {
  return {
    dim: source.dim,
    brightness: source.brightness,
    blur: source.blur,
    glow: source.glow,
  }
}

function patchFor(id) {
  if (id === "reset") return pickFilterKeys(settings.defaults())
  const found = PRESETS.find((p) => p.id === id)
  if (found) return { ...found.values }
  return pickFilterKeys(settings.defaults())
}

module.exports = { list, patchFor }
