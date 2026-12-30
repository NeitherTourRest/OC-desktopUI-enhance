const test = require("node:test")
const assert = require("node:assert/strict")
const storage = require("../lib/storage")
const settings = require("../lib/settings")

function fakeStore(initial) {
  let value = initial
  return {
    Value(_name, fallback) {
      return {
        Get: () => (value === undefined ? fallback : value),
        Set: (next) => { value = next },
      }
    },
    read: () => value,
  }
}

test("load falls back to defaults when stored data is malformed", () => {
  const Store = fakeStore({ preset: "not-a-preset", brightness: "broken" })
  const loaded = storage.load(Store, undefined, settings.defaults())
  assert.equal(loaded.preset, "sakura-night")
  assert.equal(loaded.brightness, 0.82)
})

test("save normalizes and persists settings", () => {
  const Store = fakeStore(undefined)
  storage.save(Store, undefined, { preset: "aurora", density: 4, brightness: -1 })
  assert.equal(Store.read().density, 1)
  assert.equal(storage.load(Store, undefined, settings.defaults()).preset, "aurora")
  assert.equal(storage.load(Store, undefined, settings.defaults()).brightness, 0)
})

test("custom image bytes round-trip through plugin data", async () => {
  let data = null
  const App = {
    WriteDataFileAsync: async (_name, bytes) => { data = bytes },
    ReadDataBytesAsync: async () => data,
    DeleteDataFileAsync: async () => { data = null; return true },
  }
  const Images = { FromEncoded: (bytes) => (bytes ? "img-handle" : null) }
  await storage.saveCustomImage(App, new Uint8Array([1, 2, 3]))
  const handle = await storage.loadCustomImage(App, Images)
  assert.equal(handle, "img-handle")
  assert.equal(await storage.clearCustomImage(App), true)
  assert.equal(data, null)
})

test("clearCustomImage tolerates missing DeleteDataFileAsync", async () => {
  assert.equal(await storage.clearCustomImage({}), false)
})

test("load keeps independent palette and background choices as saved", () => {
  const Store = fakeStore({ preset: "sakura-night", background: "aurora", flow: true })
  const loaded = storage.load(Store, undefined, settings.defaults())
  assert.equal(loaded.preset, "sakura-night")
  assert.equal(loaded.background, "aurora")
})

test("createDebouncer batches rapid pushes into one write and supports flush/cancel", () => {
  const writes = []
  const timers = new Map()
  let nextTimerId = 1
  const setTimer = (fn, ms) => {
    const id = nextTimerId++
    timers.set(id, {
      ms,
      fn: () => {
        timers.delete(id)
        fn()
      },
    })
    return id
  }
  const clearTimer = (id) => timers.delete(id)

  const debouncer = storage.createDebouncer((value) => writes.push(value), 200, setTimer, clearTimer)
  debouncer.push("a")
  debouncer.push("b")
  debouncer.push("c")
  assert.deepEqual(writes, [], "nothing written before delay elapses")
  assert.equal(timers.size, 1, "rapid pushes share a single scheduled timer")

  for (const { fn } of [...timers.values()]) fn()
  assert.deepEqual(writes, ["c"], "only latest value is written")

  debouncer.push("d")
  debouncer.flush()
  assert.deepEqual(writes, ["c", "d"], "flush writes pending value immediately")
  assert.equal(timers.size, 0, "flush cancels scheduled timer")

  debouncer.push("e")
  debouncer.cancel()
  assert.equal(timers.size, 0)
  for (const { fn } of [...timers.values()]) fn()
  assert.deepEqual(writes, ["c", "d"])
})
