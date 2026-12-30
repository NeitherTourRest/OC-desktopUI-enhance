// Pure-ES6-class RFC 1950 (zlib) / RFC 1951 (DEFLATE) inflater with cooperative yielding.
// No Node built-ins, no .prototype assignment, no function-constructor `new` — runs in Rune's
// psychoscript VM (where only classes are constructable and each sync segment must stay <250ms).

(function () {
  "use strict"

  var LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
  var LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
  var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
  var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
  var CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

  function defaultYield() {
    if (typeof task !== "undefined" && task.wait) return task.wait(0.015)
    return new Promise(function (r) { setTimeout(r, 15) })
  }

  class BitReader {
    constructor(buf, startByte) {
      this.buf = buf
      this.pos = startByte || 0
      this.bit = 0
    }

    readBits(count) {
      var value = 0
      var shift = 0
      for (var i = 0; i < count; i += 1) {
        if (this.pos >= this.buf.length) throw new Error("inflate: unexpected end of stream")
        value |= (((this.buf[this.pos] >> this.bit) & 1) << shift)
        this.bit += 1
        if (this.bit === 8) {
          this.bit = 0
          this.pos += 1
        }
        shift += 1
      }
      return value
    }

    alignByte() {
      if (this.bit !== 0) {
        this.bit = 0
        this.pos += 1
      }
    }
  }

  function buildHuffman(lengths) {
    var maxLen = 0
    var i
    for (i = 0; i < lengths.length; i += 1) {
      if (lengths[i] > maxLen) maxLen = lengths[i]
    }
    var counts = new Array(maxLen + 1)
    for (i = 0; i < counts.length; i += 1) counts[i] = 0
    for (i = 0; i < lengths.length; i += 1) {
      if (lengths[i] > 0) counts[lengths[i]] += 1
    }
    var firstCode = new Array(maxLen + 1)
    var symbolOffset = new Array(maxLen + 1)
    var code = 0
    var offset = 0
    firstCode[0] = 0
    symbolOffset[0] = 0
    for (var len = 1; len <= maxLen; len += 1) {
      code = (code + counts[len - 1]) << 1
      firstCode[len] = code
      symbolOffset[len] = offset
      offset += counts[len]
    }
    var cursor = symbolOffset.slice()
    var symbols = new Array(offset)
    for (var sym = 0; sym < lengths.length; sym += 1) {
      var l = lengths[sym]
      if (l > 0) {
        symbols[cursor[l]] = sym
        cursor[l] += 1
      }
    }
    return { maxLen: maxLen, counts: counts, firstCode: firstCode, symbolOffset: symbolOffset, symbols: symbols }
  }

  function decodeSymbol(reader, huff) {
    var code = 0
    for (var len = 1; len <= huff.maxLen; len += 1) {
      code = (code << 1) | reader.readBits(1)
      var first = huff.firstCode[len]
      var count = huff.counts[len]
      if (code >= first && code - first < count) {
        return huff.symbols[huff.symbolOffset[len] + (code - first)]
      }
    }
    throw new Error("inflate: invalid huffman code")
  }

  var fixedLit = null
  var fixedDist = null

  function getFixedTables() {
    if (!fixedLit) {
      var litLengths = []
      var i
      for (i = 0; i <= 143; i += 1) litLengths[i] = 8
      for (i = 144; i <= 255; i += 1) litLengths[i] = 9
      for (i = 256; i <= 279; i += 1) litLengths[i] = 7
      for (i = 280; i <= 287; i += 1) litLengths[i] = 8
      var distLengths = []
      for (i = 0; i < 32; i += 1) distLengths[i] = 5
      fixedLit = buildHuffman(litLengths)
      fixedDist = buildHuffman(distLengths)
    }
    return { lit: fixedLit, dist: fixedDist }
  }

  function readDynamicTables(reader) {
    var hlit = reader.readBits(5) + 257
    var hdist = reader.readBits(5) + 1
    var hclen = reader.readBits(4) + 4
    var clLengths = new Array(19)
    var i
    for (i = 0; i < 19; i += 1) clLengths[i] = 0
    for (i = 0; i < hclen; i += 1) {
      clLengths[CL_ORDER[i]] = reader.readBits(3)
    }
    var clHuff = buildHuffman(clLengths)
    var total = hlit + hdist
    var lengths = new Array(total)
    var idx = 0
    while (idx < total) {
      var sym = decodeSymbol(reader, clHuff)
      if (sym < 16) {
        lengths[idx] = sym
        idx += 1
      } else if (sym === 16) {
        if (idx === 0) throw new Error("inflate: repeat with no previous length")
        var prev = lengths[idx - 1]
        var rep16 = reader.readBits(2) + 3
        for (i = 0; i < rep16 && idx < total; i += 1) {
          lengths[idx] = prev
          idx += 1
        }
      } else if (sym === 17) {
        var rep17 = reader.readBits(3) + 3
        for (i = 0; i < rep17 && idx < total; i += 1) {
          lengths[idx] = 0
          idx += 1
        }
      } else if (sym === 18) {
        var rep18 = reader.readBits(7) + 11
        for (i = 0; i < rep18 && idx < total; i += 1) {
          lengths[idx] = 0
          idx += 1
        }
      } else {
        throw new Error("inflate: invalid code length symbol")
      }
    }
    return {
      lit: buildHuffman(lengths.slice(0, hlit)),
      dist: buildHuffman(lengths.slice(hlit, total)),
    }
  }

  async function inflateRawAsync(buf, startByte, yieldFn, maxOutBytes) {
    var yielder = yieldFn || defaultYield
    var reader = new BitReader(buf, startByte || 0)
    var cap = maxOutBytes || 32 * 1024 * 1024
    var outCap = Math.max(1024, Math.min(cap, Math.floor(buf.length * 2)))
    var out = new Uint8Array(outCap)
    var outLen = 0
    var sinceYield = 0

    async function maybeYield(force) {
      if (sinceYield >= 32768 || force) {
        sinceYield = 0
        await yielder()
      }
    }

    function pushByte(b) {
      if (outLen >= cap) throw new Error("inflate: output exceeded byte budget")
      if (outLen >= out.length) {
        var bigger = new Uint8Array(out.length * 2)
        bigger.set(out)
        out = bigger
      }
      out[outLen] = b
      outLen += 1
      sinceYield += 1
    }

    var lastBlock = 0
    while (!lastBlock) {
      await yielder()
      lastBlock = reader.readBits(1)
      var btype = reader.readBits(2)
      if (btype === 0) {
        reader.alignByte()
        if (reader.pos + 4 > buf.length) throw new Error("inflate: truncated stored block")
        var len = buf[reader.pos] | (buf[reader.pos + 1] << 8)
        reader.pos += 4
        for (var s = 0; s < len; s += 1) {
          if (reader.pos + s >= buf.length) throw new Error("inflate: stored block out of bounds")
          pushByte(buf[reader.pos + s])
          if (s % 16384 === 16383) await yielder()
        }
        reader.pos += len
        continue
      }
      if (btype === 3) throw new Error("inflate: invalid block type 3")

      var tables = btype === 1 ? getFixedTables() : readDynamicTables(reader)
      for (;;) {
        var sym = decodeSymbol(reader, tables.lit)
        if (sym < 256) {
          pushByte(sym)
        } else if (sym === 256) {
          break
        } else {
          var li = sym - 257
          if (li < 0 || li >= LEN_BASE.length) throw new Error("inflate: invalid length symbol")
          var length = LEN_BASE[li] + reader.readBits(LEN_EXTRA[li])
          var dsym = decodeSymbol(reader, tables.dist)
          if (dsym < 0 || dsym >= DIST_BASE.length) throw new Error("inflate: invalid distance symbol")
          var dist = DIST_BASE[dsym] + reader.readBits(DIST_EXTRA[dsym])
          if (dist > outLen) throw new Error("inflate: distance too far back")
          for (var k = 0; k < length; k += 1) {
            if (outLen >= cap) throw new Error("inflate: output exceeded byte budget")
            if (outLen >= out.length) {
              var grow = new Uint8Array(out.length * 2)
              grow.set(out)
              out = grow
            }
            out[outLen] = out[outLen - dist]
            outLen += 1
          }
          sinceYield += length
        }
        await maybeYield(false)
      }
    }
    return out.subarray(0, outLen)
  }

  async function unzlibAsync(input, yieldFn, maxOutBytes) {
    var buf = input
    if (typeof ArrayBuffer !== "undefined" && input instanceof ArrayBuffer) buf = new Uint8Array(input)
    if (!buf || buf.length < 6) throw new Error("unzlib: input too short")
    var cmf = buf[0]
    var flg = buf[1]
    if ((cmf & 0x0f) !== 8 || (((cmf << 8) | flg) % 31) !== 0) throw new Error("unzlib: invalid zlib header")
    if ((flg & 0x20) !== 0) throw new Error("unzlib: preset dictionary unsupported")
    return inflateRawAsync(buf, 2, yieldFn, maxOutBytes)
  }

  module.exports = { unzlibAsync: unzlibAsync }
})()
