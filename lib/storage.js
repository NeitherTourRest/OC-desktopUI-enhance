const settings = require("./settings")

const CUSTOM_IMAGE_FILE = "custom-background.bin"

function load(Store, _App, defaults) {
  const fallback = settings.defaults()
  const value = Store.Value("settings", fallback)
  try {
    return settings.normalize(value.Get())
  } catch {
    return settings.normalize(defaults || fallback)
  }
}

function save(Store, _App, value) {
  const next = settings.normalize(value)
  Store.Value("settings", settings.defaults()).Set(next)
  return next
}

async function saveCustomImage(App, bytes) {
  if (!App || !bytes || typeof App.WriteDataFileAsync !== "function") return false
  try {
    await App.WriteDataFileAsync(CUSTOM_IMAGE_FILE, bytes)
    return true
  } catch {
    return false
  }
}

async function readCustomBytes(App) {
  if (!App || typeof App.ReadDataBytesAsync !== "function") return null
  try {
    const bytes = await App.ReadDataBytesAsync(CUSTOM_IMAGE_FILE)
    return bytes && typeof bytes.length === "number" && bytes.length > 0 ? bytes : null
  } catch {
    return null
  }
}

async function clearCustomImage(App) {
  if (!App || typeof App.DeleteDataFileAsync !== "function") return false
  try {
    await App.DeleteDataFileAsync(CUSTOM_IMAGE_FILE)
    return true
  } catch {
    return false
  }
}

async function loadCustomImage(App, Images) {
  if (!Images || typeof Images.FromEncoded !== "function") return null
  const bytes = await readCustomBytes(App)
  return bytes ? Images.FromEncoded(bytes) : null
}

function createDebouncer(fn, delayMs = 200, setTimer, clearTimer) {
  const schedule = setTimer || ((cb, ms) => setTimeout(cb, ms))
  const cancelTimer = clearTimer || ((id) => clearTimeout(id))
  let timerId = null
  let pending = false
  let pendingValue

  function cancel() {
    if (timerId !== null && timerId !== undefined) cancelTimer(timerId)
    timerId = null
    pending = false
    pendingValue = undefined
  }

  function flush() {
    if (timerId !== null && timerId !== undefined) cancelTimer(timerId)
    timerId = null
    if (!pending) return
    const value = pendingValue
    pending = false
    pendingValue = undefined
    fn(value)
  }

  function push(value) {
    pending = true
    pendingValue = value
    if (timerId !== null && timerId !== undefined) cancelTimer(timerId)
    timerId = schedule(() => {
      timerId = null
      if (!pending) return
      const current = pendingValue
      pending = false
      pendingValue = undefined
      fn(current)
    }, delayMs)
  }

  return { push, flush, cancel }
}

module.exports = {
  load,
  save,
  saveCustomImage,
  readCustomBytes,
  clearCustomImage,
  loadCustomImage,
  createDebouncer,
  CUSTOM_IMAGE_FILE,
}
