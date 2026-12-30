const presets = require("./presets")
const filters = require("./filters")
const framing = require("./framing")

const FIT = [
  { value: "cover", label: "等比铺满" },
  { value: "fit", label: "等比适应" },
  { value: "stretch", label: "拉伸铺满" },
]
const PARTICLES = [
  { value: "sakura", label: "樱花瓣" },
  { value: "rain", label: "雨丝" },
  { value: "aurora", label: "极光星尘" },
]

function presetOptions() {
  return presets.list().map((item) => ({ value: item.id, label: item.name }))
}

function backgroundOptions() {
  return [...presetOptions(), { value: "custom", label: "自定义图片" }]
}

function render(_view, _props, value, actions) {
  const ui = require("@opencode/ui")
  const update = (patch) => { if (actions.update) actions.update(patch) }
  const controls = (children) => ui.row({ gap: 6, align: "center", wrap: true }, children)
  const label = (text) => ui.text(text, { color: "text-strong", weight: "semibold", size: 13 })
  const hint = (text) => ui.text(text, { color: "text-weak", size: 12 })
  const section = (id, title, children) => ui.col({ key: `${id}-section`, w: "full", gap: 5 }, [
    ui.text(title, { color: "text-strong", weight: "semibold", size: 16 }),
    ...children,
  ])
  const button = (key, text, onPress, disabled = false) => ui.button({ key, text, size: "small", onPress, disabled })
  const choose = (id, title, key, options) =>
    controls([label(title), ...options.map((option) => ui.button({
      key: `${id}-${option.value}`,
      text: option.label,
      size: "small",
      pressed: (key === "particleKind" && value[key] === "auto" ? "sakura" : value[key]) === option.value,
      variant: (key === "particleKind" && value[key] === "auto" ? "sakura" : value[key]) === option.value ? "contrast" : "neutral",
      onPress: () => update({ [key]: option.value }),
    }))])

  function number(id, title, key, min, max, disabled = false) {
    const step = 0.05
    const set = (n) => {
      if (!disabled && Number.isFinite(n)) update({ [key]: Math.max(min, Math.min(max, Number(n.toFixed(2)))) })
    }
    const adjust = (delta) => {
      const live = actions.current ? actions.current() : value
      set(live[key] + delta)
    }
    const nudge = (suffix, text, delta, disabled, label) => ui.button({
      key: `${id}-${suffix}`, text, label: `${label}${title}`, disabled,
      size: "small", onPress: () => adjust(delta),
    })
    return ui.col({ key: `${id}-control`, w: 294, gap: 2 }, [
      label(title),
      ui.row({ gap: 4, align: "center" }, [
        nudge("decrease", "−", -step, disabled || value[key] <= min, "降低"),
        ui.slider({
          key: id, w: 176, label: title, value: value[key], min, max, step, showValue: false, disabled,
          onChange: (event) => {
            if (event && event.committed !== false) set(event.numberValue)
          },
        }),
        nudge("increase", "+", step, disabled || value[key] >= max, "提高"),
        ui.text(value[key].toFixed(2), { key: `${id}-value`, w: 36, color: "text-strong", size: 13 }),
      ]),
    ])
  }

  const toggle = (id, title, key, inverted = false) => controls([
    label(title),
    ui.switch({
      key: id, label: title, checked: inverted ? !value[key] : value[key],
      onChange: (event) => {
        if (event && typeof event.checked === "boolean") update({ [key]: inverted ? !event.checked : event.checked })
      },
    }),
  ])

  const custom = actions.customHandle ? actions.customHandle() : undefined
  const image = value.background === "custom" ? custom : undefined
  const canAnalyze = actions.canAnalyze && actions.canAnalyze()
  const panLocked = value.zoom <= 1 && value.fitMode !== "cover"
  const limits = value.enabled && actions.framingLimits ? actions.framingLimits(value) : undefined
  const xLocked = panLocked || !!limits && !limits.x
  const yLocked = panLocked || !!limits && !limits.y
  const imageControls = [
    button("anime-pick-image", "选择自定义图片…", actions.pickImage),
    button("anime-paste-image", "粘贴临时图片", actions.pasteImage),
  ]
  const panPreset = (name) => actions.panPreset ? actions.panPreset(name) : update(framing.presetPan(name))
  const filterPreset = (id) => actions.filterPreset ? actions.filterPreset(id) : update(filters.patchFor(id))
  const directoryState = actions.backgroundDirectory ? actions.backgroundDirectory() : undefined
  const directoryChildren = []
  if (directoryState) {
    directoryChildren.push(
      label("背景图基地址（必填）"),
      hint("填写本机绝对目录路径（在文件资源管理器里复制文件夹的完整路径）；没有默认值。设置有效后，点击“自定义图片”会直接打开这个目录。"),
    )
    if (directoryState.editor) {
      directoryChildren.push(ui.field({
        key: "anime-bg-dir-input", editor: directoryState.editor, w: 320, placeholder: "绝对目录路径（必填）",
        onSubmit: (event) => { if (actions.applyBackgroundDir) actions.applyBackgroundDir(event && event.text) },
      }))
    }
    directoryChildren.push(controls([
      button("anime-bg-dir-apply", "保存基地址", () => actions.applyBackgroundDir && actions.applyBackgroundDir()),
      ...(directoryState.canChoose === false ? [] : [button("anime-bg-dir-choose", "选择文件夹…", () => actions.chooseBackgroundDir && actions.chooseBackgroundDir())]),
      button("anime-bg-dir-refresh", "检查目录", () => actions.refreshBackgroundDirectory && actions.refreshBackgroundDirectory()),
    ]))
    if (directoryState.message) directoryChildren.push(hint(directoryState.message))
    if (directoryState.images && directoryState.images.length) {
      directoryChildren.push(hint("目录中的图片（点击使用）："))
      directoryChildren.push(controls(directoryState.images.map((item, index) => ui.button({
        key: `anime-bg-dir-image-${index}`,
        text: item.name,
        size: "small",
        onPress: () => actions.openBackgroundImage && actions.openBackgroundImage(item.path),
      }))))
    }
  }

  const mascotState = actions.mascotSettings ? actions.mascotSettings() : undefined
  const mascotChildren = [
    toggle("anime-mascot", "显示左下角吉祥物", "mascot"),
    hint("在侧栏底部显示小宠物，点击可切换状态；与背景、动画互不影响。"),
  ]
  if (mascotState) {
    const defaultName = mascotState.defaultName || "oioi"
    if (mascotState.nameEditor) {
      mascotChildren.push(label("名字"))
      mascotChildren.push(controls([
        ui.field({
          key: "anime-mascot-name", editor: mascotState.nameEditor, w: 220, placeholder: `默认：${defaultName}`,
          onSubmit: (event) => { if (actions.applyMascotName) actions.applyMascotName(event && event.text) },
        }),
        button("anime-mascot-name-save", "保存名字", () => actions.applyMascotName && actions.applyMascotName()),
      ]))
    }
    mascotChildren.push(hint(`默认使用当前 OpenCode 默认主智能体名：${defaultName}；留空并保存即可恢复默认。`))
    mascotChildren.push(label("状态与文字"))
    mascotChildren.push(hint("每个状态包含状态名和对应文字，可新增、修改或删除；点击小宠物按顺序切换。"))
    const editors = Array.isArray(mascotState.moodEditors) ? mascotState.moodEditors : []
    editors.forEach((item, index) => {
      const row = []
      if (item.label) {
        row.push(ui.field({
          key: `anime-mascot-mood-${index}-label`, editor: item.label, w: 120, placeholder: "状态名",
          onSubmit: (event) => { if (actions.saveMascotMood) actions.saveMascotMood(index, { label: event && event.text }) },
        }))
      }
      if (item.quote) {
        row.push(ui.field({
          key: `anime-mascot-mood-${index}-quote`, editor: item.quote, w: 300, placeholder: "对应文字",
          onSubmit: (event) => { if (actions.saveMascotMood) actions.saveMascotMood(index, { quote: event && event.text }) },
        }))
      }
      row.push(button(`anime-mascot-mood-${index}-save`, "保存", () => actions.saveMascotMood && actions.saveMascotMood(index)))
      row.push(button(`anime-mascot-mood-${index}-remove`, "删除", () => actions.removeMascotMood && actions.removeMascotMood(index), editors.length <= 1))
      mascotChildren.push(controls(row))
    })
    mascotChildren.push(controls([
      button("anime-mascot-mood-add", "添加状态", () => actions.addMascotMood && actions.addMascotMood(), editors.length >= (mascotState.maxMoods || 24)),
      button("anime-mascot-mood-reset", "恢复默认状态", () => actions.resetMascotMoods && actions.resetMascotMoods()),
    ]))
    if (mascotState.message) mascotChildren.push(hint(mascotState.message))
  }

  return ui.col({ key: "anime-settings", gap: 12, w: "full", scrollY: true, h: "full" }, [
    section("anime-background", "背景", [
      toggle("anime-bg-enabled", "显示背景", "enabled"),
      ...(!value.enabled ? [hint("背景已隐藏。下方改动会保留，开启后可预览。")] : []),
      choose("anime-background", "使用图片", "background", custom == null ? presetOptions() : backgroundOptions()),
      ui.frame({
        key: "anime-custom-card", pad: 6, radius: 6, border: "border-weak", borderWidth: 1,
        fill: "surface-1", onFileDrop: actions.dropImage,
      }, [controls([
        ...(image == null ? [] : [ui.image({ image, w: 88, h: 48, fit: "contain", radius: 4, preview: false })]),
        ...imageControls,
        hint("图片会保存到插件数据，重启后仍保留；设置自定义图片前必须先填写有效的背景图基地址。"),
      ])]),
      ...(directoryState ? [ui.col({ key: "anime-bg-directory", w: "full", gap: 5 }, directoryChildren)] : []),
      choose("anime-fit-mode", "填充方式", "fitMode", FIT),
      hint("等比适应在 1.00× 时显示全图；继续放大后可以取景。"),
      number("anime-zoom", "取景缩放", "zoom", 1, 3),
      controls([
        number("anime-pan-x", "左右位置", "panX", 0, 1, xLocked),
        number("anime-pan-y", "上下位置", "panY", 0, 1, yLocked),
      ]),
      controls([
        button("anime-pan-left", "靠左", () => update({ panX: 0 }), xLocked),
        button("anime-pan-right", "靠右", () => update({ panX: 1 }), xLocked),
        button("anime-pan-top", "靠上", () => panPreset("top"), yLocked),
        button("anime-pan-bottom", "靠下", () => panPreset("bottom"), yLocked),
        button("anime-pan-center", "居中", () => panPreset("center"), xLocked && yLocked),
        button("anime-pan-reset", "重置取景", () => panPreset("reset")),
      ]),
      ...(xLocked || yLocked ? [hint("变灰的方向没有移动余量；放大后可调整。")] : []),
    ]),
    section("anime-filter", "滤镜", [
      ...(!value.enabled ? [hint("调节会保存；显示背景后才能看到滤镜效果。")] : []),
      controls([
        ...filters.list().map((item) => button(`anime-filter-${item.id}`, item.label, () => filterPreset(item.id))),
        button("anime-filter-reset", "重置滤镜", () => filterPreset("reset")),
        button("anime-auto-filter-run", "分析当前文件图片", actions.recomputeAutoFilter, !canAnalyze),
      ]),
      ...(!canAnalyze ? [hint("分析只适用于当前使用的文件导入背景；其他图片可用预设或手调。")] : []),
      controls([
        number("anime-dim", "背景暗度", "dim", 0, 1),
        number("anime-brightness", "背景亮度", "brightness", 0, 1),
        number("anime-blur", "柔焦模糊", "blur", 0, 1),
        number("anime-glow", "发光氛围", "glow", 0, 1),
      ]),
    ]),
    section("anime-animation", "动画", [
      controls([
        toggle("anime-paused", "显示动画", "paused", true),
        toggle("anime-flow", "流光", "flow"),
      ]),
      ...(value.paused ? [hint("动画已隐藏；下方设置会保留，开启后生效。")] : []),
      choose("anime-particle-kind", "粒子样式", "particleKind", PARTICLES),
      controls([
        number("anime-density", "粒子量（0 为不显示）", "density", 0, 1),
        number("anime-speed", "粒子速度", "speed", 0, 2),
      ]),
    ]),
    section("anime-mascot", "吉祥物", mascotChildren),
  ])
}

module.exports = { render, backgroundOptions, presetOptions }
