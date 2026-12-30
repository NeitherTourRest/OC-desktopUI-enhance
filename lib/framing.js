const settings = require("./settings")

const FIT_MODES = ["cover", "fit", "stretch"]

function fitModeIndex(mode) {
  const idx = FIT_MODES.indexOf(mode)
  return idx < 0 ? 0 : idx
}

function clamp01(value) {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
}

function cropWindow(value, imgWidth, imgHeight, winWidth, winHeight) {
  const s = settings.normalize(value)
  const iw = Number(imgWidth) > 0 ? Number(imgWidth) : 16
  const ih = Number(imgHeight) > 0 ? Number(imgHeight) : 9
  const ww = Number(winWidth) > 0 ? Number(winWidth) : 16
  const wh = Number(winHeight) > 0 ? Number(winHeight) : 9
  const aI = iw / ih
  const aW = ww / wh

  let fracW
  let fracH
  if (s.fitMode === "cover") {
    fracW = Math.min(1, aW / aI) / s.zoom
    fracH = Math.min(1, aI / aW) / s.zoom
  } else {
    fracW = 1 / s.zoom
    fracH = 1 / s.zoom
  }
  fracW = Math.min(1, Math.max(0.001, fracW))
  fracH = Math.min(1, Math.max(0.001, fracH))

  const offsetX = s.panX * Math.max(0, 1 - fracW)
  const offsetY = s.panY * Math.max(0, 1 - fracH)
  return { fracW, fracH, offsetX, offsetY }
}

function createDragTracker() {
  let anchor = null

  function panByDrag(value, event, imgWidth, imgHeight, winSize) {
    if (!event || event.cancelled) {
      anchor = null
      return null
    }
    const s = settings.normalize(value)
    if (event.phase === "down") {
      if (Number.isFinite(event.fx) && Number.isFinite(event.fy)) {
        const crop = cropWindow(s, imgWidth, imgHeight, winSize && winSize.width, winSize && winSize.height)
        anchor = { fx: event.fx, fy: event.fy, panX: s.panX, panY: s.panY, crop }
      } else {
        anchor = null
      }
      return null
    }
    const start = anchor
    if (event.phase === "up") anchor = null
    if ((event.phase !== "move" && event.phase !== "up") || !start || !Number.isFinite(event.fx) || !Number.isFinite(event.fy)) {
      return null
    }

    // Dragging the photo right (fx increases) moves the visible crop window left in source space.
    const pan = (position, delta, fraction) => {
      const travel = 1 - fraction
      return travel > 0.0001 ? clamp01(position - delta * fraction / travel) : position
    }
    const panX = pan(start.panX, event.fx - start.fx, start.crop.fracW)
    const panY = pan(start.panY, event.fy - start.fy, start.crop.fracH)
    return { panX, panY }
  }

  return { panByDrag }
}

function presetPan(name) {
  switch (name) {
    case "center":
      return { panX: 0.5, panY: 0.5 }
    case "top":
      return { panY: 0 }
    case "bottom":
      return { panY: 1 }
    case "left":
      return { panX: 0 }
    case "right":
      return { panX: 1 }
    case "reset":
    default:
      return { zoom: 1, panX: 0.5, panY: 0.5, fitMode: "cover" }
  }
}

module.exports = { FIT_MODES, fitModeIndex, cropWindow, createDragTracker, presetPan }
