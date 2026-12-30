const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif"]

function normalizeDirectory(value) {
  const raw = String(value === undefined || value === null ? "" : value)
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/\/+$/, "")
  return raw === "." ? "" : raw
}

function isValidDirectory(value) {
  const dir = normalizeDirectory(value)
  if (!dir) return true
  if (dir.startsWith("/") || /^[A-Za-z]:/.test(dir)) return false
  return !dir.split("/").includes("..")
}

function isImageName(name) {
  const clean = String(name || "").toLowerCase().split(/[?#]/)[0]
  const dot = clean.lastIndexOf(".")
  return dot >= 0 && IMAGE_EXTENSIONS.includes(clean.slice(dot + 1))
}

function imageEntries(entries) {
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && !entry.isDir && isImageName(entry.name || entry.path))
    .map((entry) => ({
      name: String(entry.name || String(entry.path || "").split("/").pop()),
      path: String(entry.path || entry.name),
      size: Number(entry.size) || 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function create(deps = {}) {
  const Workspace = deps.Workspace

  async function list(dirValue) {
    const dir = normalizeDirectory(dirValue)
    if (!isValidDirectory(dir)) {
      return { ok: false, images: [], message: "背景图目录必须是当前项目内的相对路径" }
    }
    if (!Workspace || typeof Workspace.ListDirAsync !== "function") {
      return { ok: false, images: [], message: "当前窗口不支持读取项目目录" }
    }
    try {
      const raw = await Workspace.ListDirAsync(dir || undefined)
      if (!Array.isArray(raw)) return { ok: false, images: [], message: "未找到背景图目录，请在项目中创建后刷新" }
      return { ok: true, images: imageEntries(raw), message: "" }
    } catch (error) {
      return {
        ok: false,
        images: [],
        message: `读取背景图目录失败：${(error && error.message) || "目录不存在或不在当前项目内"}`,
      }
    }
  }

  return { list }
}

module.exports = { IMAGE_EXTENSIONS, normalizeDirectory, isValidDirectory, isImageName, imageEntries, create }
