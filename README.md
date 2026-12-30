# Anime UI

An OpenCode Desktop 2.6 GUI plugin for custom window backgrounds, filters and particle animation. It targets plugin contract `1.22`.

## Features

- **Background**: show/hide, built-in images, custom image import, drag-and-drop, clipboard image, fill modes, zoom and pan alignment. Adjust values with sliders or `−` / `+` buttons. Axes without cropping room are disabled until zoomed.
- **Filters**: dim, brightness, blur, glow, one-click presets, and optional analysis of a file-imported background. Changing the background never changes filters.
- **Animation**: particle kind, density, speed and an independent light streak overlay. Hiding animation keeps your settings; particles and background stay independent.
- **Mascot**: the bottom-left `oioi` cat-girl card can be shown or hidden in settings; click it to cycle moods. It is independent of background visibility.

Open `/anime-settings` in OpenCode Desktop to configure the plugin. The plugin keeps the `anime-ui` store ID and is compatible with settings saved by earlier versions.

## Background image directory

In **Background**, the `背景图目录` field sets a directory relative to the project currently open in OpenCode Desktop — not the plugin's install folder (default `backgrounds`). Put image files (PNG/JPG/JPEG/WebP/GIF) in that folder, click **刷新图片**, then click a filename to use it as your custom background. The chosen image is copied into plugin storage, so it stays after restart. Directories outside the active workspace are rejected by the host; use **从文件导入** or **粘贴临时图片** for those.

## Install

Copy or clone this folder into your OpenCode plugins directory, for example as a directory junction on Windows:

```powershell
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.config\opencode\plugins" | Out-Null
New-Item -ItemType Junction -Path "$env:USERPROFILE\.config\opencode\plugins\anime-ui" -Target "<path-to-this-folder>"
```

Restart OpenCode Desktop and confirm the plugin once in the **Enable plugin "Anime UI"?** prompt. Changes to plugin files require a one-time confirmation again. The plugin requests the `shaders` and `clipboard-read` capabilities.

## Behavior

| Control | Effect |
|---|---|
| Show background | Toggles background visibility only. Other sections remain configurable while hidden. |
| Image selection | Switches the image only and preserves framing and filters. Custom image appears only when an image is available. |
| Import file / drop | Applies and saves the image. Cancelled or failed loads keep the current state. |
| Paste temporary image | Applies a clipboard image for the current run only; does not analyze filters. |
| Fill mode / zoom | Controls how the image fits the window and the crop area. |
| Pan controls | Move only in directions with available room. Center moves both axes; reset restores cover, 1.00× and center. |
| Filter sliders and presets | Change only filter values. Analyze current file image is enabled only for a file-imported background. |
| Show animation / light streak | The first hides the whole animation overlay; the second toggles only the light streaks. |
| Particle kind / density / speed | Control shape, visible count and motion independently. Zero density hides particles; zero speed freezes them. |
| Show mascot | Shows or hides the bottom-left `oioi` card. Clicking it switches mood and emits a particle burst. |

Custom files are limited to 12 MiB. Automatic pixel analysis supports JPG/PNG files up to 3 MiB and 2 megapixels; other files can be displayed and filtered manually. Clipboard images are kept for the current session only.

## Development

```powershell
node --test test/*.test.js
```

Optional Rune headless integration replay (requires OpenCode Desktop and Pillow):

```powershell
python test/rune-controls.py --exe <DesktopExecutable> --out <ExistingScratchDirectory>
```

## Uninstall

Disable or reload Anime UI under **Settings → Extensions → Plugins**. Removing the plugin folder or junction does not affect OpenCode sessions or user data.

## License

MIT. See [LICENSE](LICENSE). The JPEG analyzer is based on `jpeg-js` (BSD-3-Clause); its license is in `lib/vendor/jpeg-js.LICENSE.txt`.
