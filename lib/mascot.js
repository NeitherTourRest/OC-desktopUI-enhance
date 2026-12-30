const presets = require("./presets")
const settings = require("./settings")

const MOODS = [
  { id: "sleepy", label: "犯困", quote: "月亮都没睡，oioi 也不困……" },
  { id: "sparkle", label: "星星眼", quote: "这颗星星有点像你的任务栏。" },
  { id: "proud", label: "得意", quote: "哼，今天的代码也有本喵守护。" },
  { id: "hungry", label: "想吃鱼", quote: "写完这一段就去吃小鱼干吧。" },
]

function moods() {
  return MOODS.map((mood) => ({ ...mood }))
}

function next(index) {
  const length = MOODS.length
  const value = Number.isFinite(Number(index)) ? Number(index) : -1
  return (((value + 1) % length) + length) % length
}

function current(index) {
  return moods()[next(index - 1)]
}

function render(view, props, value, state) {
  if (!value || value.mascot === false) return null
  const ui = require("@opencode/ui")
  const colors = presets.get(settings.normalize(value).preset).colors.dark
  const mood = current(state && Number.isFinite(state.moodIndex) ? state.moodIndex : 0)
  const imageProps = state && state.handle
    ? { image: state.handle, w: 44, h: 44, fit: "cover", preview: false }
    : { src: (state && state.image) || "assets/mascot.jpg", w: 44, h: 44, fit: "cover", preview: false }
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
  }, [
    ui.row({ gap: 8, align: "center" }, [
      ui.image(imageProps),
      ui.col({ gap: 2 }, [
        ui.text(`oioi · ${mood.label}`, { size: 12, color: colors.primary, weight: "semibold" }),
        ui.text("✦", { size: 10, color: colors.interactive }),
      ]),
    ]),
    ui.text(mood.quote, { size: 11, color: "#f4e9f2" }),
  ])
}

module.exports = { moods, next, current, render }
