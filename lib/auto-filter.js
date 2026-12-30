const inflate = require("./vendor/inflate.js")
const jpegDecode = require("./vendor/jpeg-decoder.js")

const FILTERS = ["dim", "brightness", "blur", "glow"]
// Hard budgets so the plugin never approaches psychoscript's 64 MiB VM heap limit.
// Images larger than these still display normally via host Images; auto filter uses a preset fallback.
const MAX_DECODE_BYTES = 3 * 1024 * 1024 // 3 MiB compressed file bytes
const MAX_DECODE_PIXELS = 2 * 1000 * 1000 // 2 MP pixels (~8 MiB RGBA max)

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function round2(value) {
  return Math.round(value * 100) / 100
}

function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function toUint8(bytes) {
  if (!bytes) return null
  if (bytes instanceof Uint8Array) return bytes
  if (typeof ArrayBuffer !== "undefined" && bytes instanceof ArrayBuffer) return new Uint8Array(bytes)
  if (bytes.buffer && typeof bytes.length === "number") return new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.length)
  return null
}

function defaultYield() {
  if (typeof task !== "undefined" && task.wait) return task.wait(0.015)
  return new Promise((resolve) => setTimeout(resolve, 15))
}

async function decodePng(buf, yieldFn) {
  if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = -1
  let interlace = -1
  let plte = null
  let trns = null
  const idats = []
  let idatTotal = 0

  while (offset + 12 <= buf.length) {
    const len = dv.getUint32(offset)
    const type = String.fromCharCode(buf[offset + 4], buf[offset + 5], buf[offset + 6], buf[offset + 7])
    const dataStart = offset + 8
    const dataEnd = dataStart + len
    if (dataEnd + 4 > buf.length) return null
    if (type === "IHDR" && len >= 13) {
      width = dv.getUint32(dataStart)
      height = dv.getUint32(dataStart + 4)
      bitDepth = buf[dataStart + 8]
      colorType = buf[dataStart + 9]
      interlace = buf[dataStart + 12]
    } else if (type === "PLTE") {
      plte = buf.subarray(dataStart, dataEnd)
    } else if (type === "tRNS") {
      trns = buf.subarray(dataStart, dataEnd)
    } else if (type === "IDAT") {
      idats.push(buf.subarray(dataStart, dataEnd))
      idatTotal += len
    } else if (type === "IEND") {
      break
    }
    offset = dataEnd + 4
  }

  if (!width || !height || width > 8000 || height > 8000 || width * height > MAX_DECODE_PIXELS) return null
  if (bitDepth !== 8 || interlace !== 0) return null
  const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
  const channels = channelsByType[colorType]
  if (!channels || (colorType === 3 && !plte)) return null
  if (!idats.length || !idatTotal) return null

  const idat = new Uint8Array(idatTotal)
  let pos = 0
  for (const part of idats) {
    idat.set(part, pos)
    pos += part.length
  }

  const bpp = channels
  const stride = width * bpp
  const maxOut = height * (stride + 1) + 65536
  let raw = await inflate.unzlibAsync(idat, yieldFn, maxOut)
  const needed = height * (stride + 1)
  if (raw.length < needed) return null

  const unp = new Uint8Array(height * stride)
  for (let y = 0; y < height; y += 1) {
    if (yieldFn && (y % 32) === 0) await yieldFn()
    const rowStart = y * (stride + 1)
    const filter = raw[rowStart]
    const outRow = y * stride
    const prevRow = (y - 1) * stride
    if (filter > 4) return null
    for (let x = 0; x < stride; x += 1) {
      const val = raw[rowStart + 1 + x]
      const a = x >= bpp ? unp[outRow + x - bpp] : 0
      const b = y > 0 ? unp[prevRow + x] : 0
      const c = x >= bpp && y > 0 ? unp[prevRow + x - bpp] : 0
      let outVal
      switch (filter) {
        case 0: outVal = val; break
        case 1: outVal = val + a; break
        case 2: outVal = val + b; break
        case 3: outVal = val + ((a + b) >> 1); break
        case 4: outVal = val + paeth(a, b, c); break
        default: outVal = val
      }
      unp[outRow + x] = outVal & 0xff
    }
  }

  raw = null
  const out = new Uint8Array(width * height * 4)
  const pxCount = width * height
  for (let i = 0; i < pxCount; i += 1) {
    const si = i * bpp
    const di = i * 4
    if (colorType === 6) {
      out[di] = unp[si]; out[di + 1] = unp[si + 1]; out[di + 2] = unp[si + 2]; out[di + 3] = unp[si + 3]
    } else if (colorType === 2) {
      out[di] = unp[si]; out[di + 1] = unp[si + 1]; out[di + 2] = unp[si + 2]; out[di + 3] = 255
    } else if (colorType === 0) {
      out[di] = unp[si]; out[di + 1] = unp[si]; out[di + 2] = unp[si]; out[di + 3] = 255
    } else if (colorType === 4) {
      out[di] = unp[si]; out[di + 1] = unp[si]; out[di + 2] = unp[si]; out[di + 3] = unp[si + 1]
    } else if (colorType === 3) {
      const idx = unp[si]
      const pi = idx * 3
      out[di] = plte[pi] || 0; out[di + 1] = plte[pi + 1] || 0; out[di + 2] = plte[pi + 2] || 0
      out[di + 3] = trns && idx < trns.length ? trns[idx] : 255
    }
  }
  return { width, height, data: out }
}

async function decodePixels(bytes, options = {}) {
  try {
    const buf = toUint8(bytes)
    if (!buf || buf.length < 4 || buf.length > MAX_DECODE_BYTES) return null
    const yieldFn = options.yieldFn || defaultYield
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return await decodePng(buf, yieldFn)
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      const res = await jpegDecode(buf, {
        useTArray: true,
        maxMemoryUsageInMB: 24,
        maxResolutionInMP: options.allowFullRes ? 24 : 2,
        yieldFn,
        statsMaxDim: options.allowFullRes ? undefined : (options.statsMaxDim || 96),
      })
      if (!res || !res.width || !res.height || !res.data) return null
      await yieldFn()
      return { width: res.width, height: res.height, data: res.data }
    }
    return null
  } catch {
    return null
  }
}

function computeFilterFromPixels(rgba, width, height) {
  if (!rgba || !(width > 0) || !(height > 0) || rgba.length < width * height * 4) {
    return { dim: 0.25, brightness: 0.85, blur: 0, glow: 0.5 }
  }
  const w = Math.floor(width)
  const h = Math.floor(height)
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 6000)))
  const hist = new Uint32Array(32)
  let count = 0
  let sumLum = 0
  let sumSat = 0
  let sumLocalDiff = 0
  let diffCount = 0

  const lumAt = (x, y) => {
    const i = (y * w + x) * 4
    return (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) / 255
  }

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
      const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255
      const bin = Math.min(31, Math.floor(lum * 32))
      hist[bin] += 1
      count += 1
      sumLum += lum
      sumSat += sat
      if (x + step < w) {
        sumLocalDiff += Math.abs(lum - lumAt(x + step, y))
        diffCount += 1
      }
    }
  }

  const total = count || 1
  const meanL = sumLum / total
  const meanSat = sumSat / total
  const localDiff = diffCount ? sumLocalDiff / diffCount : 0

  let acc = 0
  let p85 = meanL
  for (let bin = 0; bin < 32; bin += 1) {
    acc += hist[bin]
    if (acc >= total * 0.85) {
      p85 = (bin + 0.5) / 32
      break
    }
  }

  // Luminance estimate blends mean brightness with bright-region brightness so bright skies
  // do not wash out white text even if half the image is dark.
  const lEff = clamp(meanL * 0.55 + p85 * 0.45, 0, 1)
  const dim = round2(clamp((lEff - 0.18) * 0.78, 0.08, 0.62))
  const brightness = round2(clamp(1.12 - lEff * 0.3, 0.82, 1.0))
  const blur = round2(clamp((localDiff - 0.055) * 1.8, 0, 0.18))
  const glow = round2(clamp(0.5 + (meanSat - 0.3) * 0.2, 0.35, 0.65))

  return { dim, brightness, blur, glow }
}

async function computeFilterFromBytes(bytes, options = {}) {
  const decoded = await decodePixels(bytes, options)
  if (!decoded) return null
  if (options && options.yieldFn) await options.yieldFn()
  return computeFilterFromPixels(decoded.data, decoded.width, decoded.height)
}

module.exports = { FILTERS, MAX_DECODE_BYTES, MAX_DECODE_PIXELS, decodePixels, computeFilterFromPixels, computeFilterFromBytes }
