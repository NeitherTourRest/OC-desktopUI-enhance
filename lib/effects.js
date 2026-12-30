const particles = require("./particles")
const settings = require("./settings")

const MAX_SHAPES = 2048

function enabled(value) {
  const s = settings.normalize(value)
  return !s.reducedMotion && !s.paused
}

function alphaColor(hex, alpha) {
  const base = String(hex || "#ffffff").slice(0, 7)
  const suffix = Math.max(0, Math.min(255, Math.round(alpha * 255))).toString(16).padStart(2, "0")
  return `${base}${suffix}`
}

function polygonFor(item, colors) {
  const angle = (item.rotation * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const size = item.size * 1.4
  const points = []
  for (const [px, py] of [[-size, 0], [0, -size * 0.65], [size, 0], [0, size * 0.65]]) {
    const rx = px * cos - py * sin
    const ry = px * sin + py * cos
    points.push([Number((item.x + rx).toFixed(2)), Number((item.y + ry).toFixed(2))])
  }
  return { kind: "polygon", points, fill: alphaColor(colors.petal, item.alpha), stroke: alphaColor(colors.petalStroke, item.alpha * 0.8), strokeWidth: 0.5 }
}

function shapes(state, value) {
  if (!enabled(value) || !state || !Array.isArray(state.items)) return []
  const s = settings.normalize(value)
  const colors = { petal: "#ff8fb1", petalStroke: "#f4e9f2", rain: "#54e6ff", aurora: "#7dffd0", burst: "#e9f6ff" }
  const out = []
  if (s.flow) {
    const height = state.height || 800
    const width = state.width || 1200
    const y = height * (0.5 + 0.30 * Math.sin((state.flowTime || 0) * 0.45))
    out.push({ kind: "line", from: [0, y], to: [width, y - height * 0.25], color: "#6da8ff14", width: 32 })
    out.push({ kind: "line", from: [0, y + 12], to: [width, y - height * 0.25 + 12], color: "#ffd1f00e", width: 14 })
  }
  for (const item of state.items) {
    if (out.length >= MAX_SHAPES) break
    if (item.kind === "rain") {
      out.push({ kind: "line", from: [item.x, item.y], to: [item.x - 3, item.y + 16], color: alphaColor(colors.rain, item.alpha * 0.75), width: 1.2 })
    } else if (item.kind === "aurora") {
      out.push({ kind: "circle", center: [item.x, item.y], radius: item.size * 1.8, fill: alphaColor(colors.aurora, item.alpha * 0.35) })
    } else {
      out.push(polygonFor(item, colors))
    }
  }
  if (Array.isArray(state.bursts)) {
    for (const burst of state.bursts) {
      if (out.length >= MAX_SHAPES) break
      const radius = 8 + burst.age * 35
      const alpha = Math.max(0, 1 - burst.age / burst.life)
      for (let index = 0; index < 8 && out.length < MAX_SHAPES; index += 1) {
        const angle = (Math.PI * 2 * index) / 8
        out.push({
          kind: "line",
          from: [burst.x + Math.cos(angle) * radius * 0.45, burst.y + Math.sin(angle) * radius * 0.45],
          to: [burst.x + Math.cos(angle) * radius, burst.y + Math.sin(angle) * radius],
          color: alphaColor(colors.burst, alpha),
          width: 1.5,
        })
      }
    }
  }
  return out.slice(0, MAX_SHAPES)
}

function burst(state, pointer, options = {}) {
  if (!state || !pointer || !Number.isFinite(Number(pointer.x)) || !Number.isFinite(Number(pointer.y))) return state
  state.bursts = Array.isArray(state.bursts) ? state.bursts : []
  state.bursts.push({ x: Number(pointer.x), y: Number(pointer.y), age: 0, life: Number(options.life) || 0.8 })
  if (state.bursts.length > 8) state.bursts.splice(0, state.bursts.length - 8)
  return state
}

function advance(state, dt, pointer, options = {}) {
  particles.step(state, dt, pointer, options)
  state.flowTime = ((state.flowTime || 0) + dt) % ((Math.PI * 2) / 0.45)
  if (Array.isArray(state.bursts)) {
    state.bursts = state.bursts.filter((burst) => {
      burst.age += Math.max(0, Number(dt) || 0)
      return burst.age < burst.life
    })
  }
  return state
}

function render(view, props, value, state) {
  if (!enabled(value)) return null
  const ui = require("@opencode/ui")
  const width = Number(props && props.width) || state.width || 1200
  const height = Number(props && props.height) || state.height || 800
  return ui.canvas({
    w: "full",
    h: "full",
    viewBox: [width, height],
    shapes: shapes(state, value),
    disabled: true,
    crisp: false,
  })
}

function slotNode(view, props, value, state) {
  const active = render(view, props, value, state)
  if (active) return active
  const ui = require("@opencode/ui")
  // Keep a non-null, non-interactive node so the window.overlay slot stays live and
  // its Images.State(Dep::Image) subscription keeps the background texture pinned.
  return ui.canvas({ w: 0, h: 0, shapes: [], disabled: true })
}

module.exports = { MAX_SHAPES, enabled, shapes, burst, advance, render, slotNode }
