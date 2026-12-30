const presets = require("./presets")
const settings = require("./settings")
const config = require("./mascot-config")

function moods() {
  return config.defaultMoods()
}

function listFor(value) {
  return config.normalizeMoods(value && typeof value === "object" ? value.mascotMoods : undefined)
}

function displayName(value, defaultName) {
  const saved = config.normalizeName(value && typeof value === "object" ? value.mascotName : "")
  return saved || config.normalizeName(defaultName) || config.FALLBACK_NAME
}

function next(index, length) {
  const total = Number(length) > 0 ? Math.floor(Number(length)) : config.defaultMoods().length
  const value = Number.isFinite(Number(index)) ? Number(index) : -1
  return (((value + 1) % total) + total) % total
}

function current(index, list) {
  const items = Array.isArray(list) && list.length ? config.normalizeMoods(list) : moods()
  const total = items.length
  const value = Number.isFinite(Number(index)) ? Number(index) : 0
  return items[((value % total) + total) % total]
}

function render(view, props, value, state) {
  if (!value || value.mascot === false) return null
  const ui = require("@opencode/ui")
  const normalized = settings.normalize(value)
  const colors = presets.get(normalized.preset).colors.dark
  const items = state && Array.isArray(state.moods) && state.moods.length
    ? config.normalizeMoods(state.moods)
    : normalized.mascotMoods
  const mood = current(state && Number.isFinite(state.moodIndex) ? state.moodIndex : 0, items)
  const name = displayName(
    { mascotName: state && state.name ? state.name : normalized.mascotName },
    state && state.defaultName,
  )
  const imageProps = state && state.handle
    ? { image: state.handle, w: 44, h: 44, fit: "cover", preview: false }
    : { src: (state && state.image) || "assets/mascot.jpg", w: 44, h: 44, fit: "cover", preview: false }
  const children = [
    ui.row({ gap: 8, align: "center" }, [
      ui.image(imageProps),
      ui.col({ gap: 2 }, [
        ui.text(`${name} · ${mood.label}`, { size: 12, color: colors.primary, weight: "semibold" }),
        ui.text("✦", { size: 10, color: colors.interactive }),
      ]),
    ]),
  ]
  if (mood.quote) children.push(ui.text(mood.quote, { size: 11, color: "#f4e9f2" }))
  return ui.col({
    gap: 6,
    pad: 8,
    radius: 14,
    fill: "#151a3acc",
    border: colors.primary,
    borderWidth: 1,
    hover: `${colors.surface}dd`,
    pressScale: 0.98,
    hoverTransition: 0.2,
    cursor: "pointer",
    onPress: state && state.onPress,
  }, children)
}

module.exports = { moods, listFor, displayName, next, current, render }
