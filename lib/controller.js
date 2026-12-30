const settings = require("./settings")

function create(initial, { render, persist }) {
  let value = settings.normalize(initial)
  let crop = null

  function draw(committed) {
    render(crop ? settings.mergePatch(value, crop) : value, committed)
  }

  function receive(next) {
    const normalized = settings.normalize(next)
    if (JSON.stringify(normalized) === JSON.stringify(value)) return false
    if (crop && ["zoom", "panX", "panY", "fitMode"].some((key) => normalized[key] !== value[key])) crop = null
    value = normalized
    draw(true)
    return true
  }

  function commit(patch) {
    const next = settings.mergePatch(value, patch)
    const cancelled = crop && patch && ["zoom", "panX", "panY", "fitMode"].some((key) => patch[key] !== undefined)
    if (cancelled) crop = null
    if (receive(next)) persist(next)
    else if (cancelled) draw(false)
    return value
  }

  function previewCrop(patch) {
    crop = { panX: patch.panX, panY: patch.panY }
    draw(false)
  }

  function finishCrop(cancelled) {
    if (!crop) return
    const final = crop
    crop = null
    if (cancelled) draw(false)
    else commit(final)
  }

  return { current: () => value, receive, commit, previewCrop, finishCrop }
}

module.exports = { create }
