const DESCRIPTORS = [
  { id: "settings", title: "Anime UI: 打开设置", description: "设置背景、滤镜、动画与吉祥物", slash: "anime-settings", runKey: "openSettings" },
  { id: "next-background", title: "Anime UI: 下一张背景图", description: "轮换内置背景", slash: "anime-bg-next", runKey: "nextBackground" },
  { id: "paste-image", title: "Anime UI: 剪贴板图片设为背景", description: "以剪贴板图片作为本次背景", slash: "anime-paste", runKey: "pasteImage" },
  { id: "pick-image", title: "Anime UI: 选择自定义背景图片", description: "从背景图基地址选择图片", slash: "anime-pick", runKey: "pickImage" },
]

function descriptors() {
  return DESCRIPTORS.map((item) => ({ ...item }))
}

function register(ctx, actions) {
  for (const item of descriptors()) {
    ctx.AddCommand({
      id: item.id,
      title: item.title,
      description: item.description,
      slash: { name: item.slash },
      run: () => actions[item.runKey](),
    })
  }
}

module.exports = { register, descriptors }
