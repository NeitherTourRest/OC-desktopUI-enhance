const FALLBACK_NAME = "oioi"
const MAX_MOODS = 24
const MAX_NAME_LENGTH = 32
const MAX_LABEL_LENGTH = 24
const MAX_QUOTE_LENGTH = 200

const DEFAULT_MOODS = [
  { id: "sleepy", label: "犯困", quote: "月亮都没睡，oioi 也不困……" },
  { id: "sparkle", label: "星星眼", quote: "这颗星星有点像你的任务栏。" },
  { id: "proud", label: "得意", quote: "哼，今天的代码也有本喵守护。" },
  { id: "hungry", label: "想吃鱼", quote: "写完这一段就去吃小鱼干吧。" },
]

function cleanText(value, max) {
  if (typeof value !== "string") return ""
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
}

function normalizeName(value) {
  return cleanText(value, MAX_NAME_LENGTH)
}

function normalizeLabel(value) {
  return cleanText(value, MAX_LABEL_LENGTH)
}

function normalizeQuote(value) {
  return cleanText(value, MAX_QUOTE_LENGTH)
}

function defaultMoods() {
  return DEFAULT_MOODS.map((item) => ({ ...item }))
}

function cleanId(value) {
  if (typeof value !== "string") return ""
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24)
}

function nextId(used) {
  let n = 1
  while (used.includes(`mood-${n}`)) n += 1
  return `mood-${n}`
}

function normalizeMoods(value) {
  if (!Array.isArray(value)) return defaultMoods()
  const out = []
  const used = []
  for (let i = 0; i < value.length && out.length < MAX_MOODS; i += 1) {
    const entry = value[i]
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
    let label = normalizeLabel(entry.label)
    const quote = normalizeQuote(entry.quote)
    if (!label && !quote) continue
    if (!label) label = "状态"
    let id = cleanId(entry.id)
    if (!id || used.includes(id)) id = nextId(used)
    used.push(id)
    out.push({ id, label, quote })
  }
  return out.length ? out : defaultMoods()
}

function createMood(list, label, quote) {
  const moods = Array.isArray(list) ? list : []
  const used = moods.map((item) => (item && typeof item.id === "string" ? item.id : ""))
  return {
    id: nextId(used),
    label: normalizeLabel(label) || "新状态",
    quote: normalizeQuote(quote) || "在这里写下这个状态的文字",
  }
}

module.exports = {
  FALLBACK_NAME,
  MAX_MOODS,
  MAX_NAME_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_QUOTE_LENGTH,
  defaultMoods,
  normalizeName,
  normalizeLabel,
  normalizeQuote,
  normalizeMoods,
  createMood,
}
