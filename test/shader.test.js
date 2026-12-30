const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const root = path.join(__dirname, "..")

function read(name) {
  return fs.readFileSync(path.join(root, "shaders", name), "utf8")
}

test("shader files exist and stay below the host source limit", () => {
  for (const name of ["background.wgsl"]) {
    const file = path.join(root, "shaders", name)
    assert.ok(fs.existsSync(file), `${name} is missing`)
    assert.ok(fs.statSync(file).size < 64 * 1024, `${name} is too large`)
  }
})

test("background shader uses single hardware bilinear fetch and uniform-gated blur", () => {
  const source = read("background.wgsl")
  assert.match(source, /fn\s+fs_main\s*\(/)
  assert.match(source, /rune_sample_srgb/)
  assert.match(source, /textureSampleLevel\(/, "must use GPU hardware bilinear sampling instead of 4-load software path")
  assert.doesNotMatch(source, /rune_tex0_srgb\s*\(/, "must not call expensive rune_tex0_srgb helpers")
  assert.doesNotMatch(source, /rune_param\s*\(/, "uniforms read directly from u_rune.params vec4 slots")
  assert.match(source, /blur\s*>\s*0\.01/, "extra blur taps must sit behind a uniform branch and stay off by default")
})

test("background shader blends through dark panels by luminance while protecting text", () => {
  const source = read("background.wgsl")
  // Dark native panels (like default theme #161616, lum ~0.086) are opaque in ui.a, so
  // alpha-only mixing hides the background. Shader must mix by luminance with a smoothstep guard.
  assert.match(source, /smoothstep\(/, "uses smoothstep luminance guard so dark panels show background but text does not")
  assert.match(source, /ui\.a[\s\S]{0,80}wash|wash[\s\S]{0,80}ui\.a/, "combines ui alpha with wash factor")
})

test("background shader applies manual crop uniforms", () => {
  const source = read("background.wgsl")
  assert.match(source, /u_rune\.params\[2\]/, "reads zoom/pan/fitMode uniform vec4")
  assert.match(source, /u_rune\.params\[3\]/, "reads image dimensions uniform vec4")
})

test("contain geometry letterboxes a wide image vertically and a tall image horizontally", () => {
  const source = read("background.wgsl")
  assert.match(source, /let cw = min\(1\.0, a_i \/ a_w\)/)
  assert.match(source, /let ch = min\(1\.0, a_w \/ a_i\)/)
})

test("full-page texture sampling uses the bound texture footprint instead of a stale atlas rect", () => {
  const source = read("background.wgsl")
  assert.match(source, /let span = select\([^;]+tex_dim/, "full-page texture falls back to its real dimensions")
})

test("background shader renders a non-black fallback color when texture slot is unbound", () => {
  const source = read("background.wgsl")
  // Unbound t_tex0 has atlas_uv.z <= 0: fallback must never be pure black (0,0,0).
  const guardIdx = source.indexOf("slot.atlas_uv.z <= 0.0")
  assert.ok(guardIdx >= 0, "unbound texture guard exists")
  const fallbackBlock = source.slice(guardIdx, guardIdx + 300)
  const vecMatch = fallbackBlock.match(/return\s+vec4<f32>\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/)
  assert.ok(vecMatch, "fallback block returns an explicit rgba color")
  const [r, g, b] = vecMatch.slice(1, 4).map(Number)
  assert.ok(r + g + b > 0.3, `unbound texture fallback must be a visible color, got rgb(${r},${g},${b})`)
})

