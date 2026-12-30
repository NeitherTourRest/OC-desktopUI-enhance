const PRESETS = [
  {
    id: "sakura-night",
    name: "月下樱花",
    background: "assets/sakura-night.jpg",
    particle: "sakura",
    colors: {
      dark: { background: "#0b1026", surface: "#151a3a", ink: "#f4e9f2", primary: "#ff8fb1", interactive: "#8fd3ff" },
      light: { background: "#fff4f7", surface: "#ffffff", ink: "#3a2440", primary: "#e86a9a", interactive: "#4c9bd8" },
    },
    shader: { tint: [1, 0.72, 0.86], stars: 0.8, petals: 1 },
  },
  {
    id: "neon-rain",
    name: "霓虹雨夜",
    background: "assets/neon-rain.jpg",
    particle: "rain",
    colors: {
      dark: { background: "#05060f", surface: "#0d1024", ink: "#e9f6ff", primary: "#ff4fd8", interactive: "#54e6ff" },
      light: { background: "#f1f7ff", surface: "#ffffff", ink: "#18233d", primary: "#c23bd0", interactive: "#1f9bd1" },
    },
    shader: { tint: [0.55, 0.8, 1], stars: 0.25, petals: 0 },
  },
  {
    id: "aurora",
    name: "极光梦境",
    background: "assets/aurora.jpg",
    particle: "aurora",
    colors: {
      dark: { background: "#06131c", surface: "#0d2530", ink: "#e8fff8", primary: "#7dffd0", interactive: "#9db8ff" },
      light: { background: "#f1fffb", surface: "#ffffff", ink: "#17343a", primary: "#2fb89a", interactive: "#5f7fe0" },
    },
    shader: { tint: [0.55, 1, 0.85], stars: 0.6, petals: 0 },
  },
]

function list() {
  return PRESETS.map((preset) => ({ ...preset, colors: { dark: { ...preset.colors.dark }, light: { ...preset.colors.light } }, shader: { ...preset.shader } }))
}

function get(id) {
  return list().find((preset) => preset.id === id) || list()[0]
}

function nextColorPatch(presetId) {
  const all = list()
  const index = all.findIndex((p) => p.id === presetId)
  const next = all[(index + 1) % all.length] || all[0]
  return { preset: next.id }
}

function nextBackgroundPatch(currentBackground, presetId) {
  const all = list()
  let index = all.findIndex((p) => p.id === currentBackground)
  if (index < 0) index = all.findIndex((p) => p.id === presetId)
  const next = all[(index + 1) % all.length] || all[0]
  return { background: next.id }
}

module.exports = { list, get, nextColorPatch, nextBackgroundPatch }
