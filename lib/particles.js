const HARD_CAP = 160
const TAU = Math.PI * 2

function random(seed) {
  let value = seed >>> 0
  return () => {
    value = (value + 0x6d2b79f5) >>> 0
    let result = value
    result = Math.imul(result ^ (result >>> 15), result | 1)
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61)
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296
  }
}

function boundsOf(bounds) {
  const width = Number(bounds && bounds.width)
  const height = Number(bounds && bounds.height)
  return {
    width: Number.isFinite(width) && width > 0 ? width : 1,
    height: Number.isFinite(height) && height > 0 ? height : 1,
  }
}

function wrap(value, size) {
  return ((value % size) + size) % size
}

function create(seed, bounds, options = {}) {
  const size = boundsOf(bounds)
  const requested = Number.isFinite(Number(options.count)) ? Math.max(0, Math.floor(Number(options.count))) : 48
  const cap = Number.isFinite(Number(options.cap)) ? Math.max(0, Math.floor(Number(options.cap))) : HARD_CAP
  const count = Math.min(requested, cap, HARD_CAP)
  const next = random(Number.isFinite(Number(seed)) ? Number(seed) : 1)
  const items = []
  for (let index = 0; index < count; index += 1) {
    items.push({
      x: next() * size.width,
      y: next() * size.height,
      vx: (next() - 0.5) * 24,
      vy: 10 + next() * 34,
      size: 2 + next() * 5,
      alpha: 0.35 + next() * 0.6,
      phase: next() * TAU,
      rotation: next() * 360,
      spin: (next() - 0.5) * 90,
      kind: options.kind || "sakura",
    })
  }
  return { seed, width: size.width, height: size.height, time: 0, items }
}

function step(state, dt, pointer, options = {}) {
  if (!state || !Array.isArray(state.items)) return state
  const delta = Math.min(0.1, Math.max(0, Number(dt) || 0))
  const speed = Number.isFinite(Number(options.speed)) ? Number(options.speed) : 1
  const active = Boolean(pointer && pointer.active)
  const pointerX = Number(pointer && pointer.x)
  const pointerY = Number(pointer && pointer.y)
  const influence = Number.isFinite(Number(options.influence)) ? Number(options.influence) : 160

  for (const item of state.items) {
    let vx = item.vx
    let vy = item.vy
    if (active && Number.isFinite(pointerX) && Number.isFinite(pointerY)) {
      const dx = item.x - pointerX
      const dy = item.y - pointerY
      const distance = Math.sqrt(dx * dx + dy * dy)
      if (distance > 0 && distance < influence) {
        const push = (1 - distance / influence) * 80
        vx += (dx / distance) * push
        vy += (dy / distance) * push
      }
    }
    item.x = wrap(item.x + vx * delta * speed, state.width)
    item.y = wrap(item.y + vy * delta * speed, state.height)
    item.rotation = wrap(item.rotation + item.spin * delta * speed, 360)
    item.phase += delta * speed
  }
  state.time += delta
  return state
}

module.exports = { create, step, HARD_CAP }
