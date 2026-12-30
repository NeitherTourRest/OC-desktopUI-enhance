# Anime UI

An OpenCode Desktop 2.6 GUI plugin for custom window backgrounds, filters and particle animation. It targets plugin contract `1.22`.

## Features

- **Background**: show/hide, built-in images, a required absolute base directory for custom images, native image picker that opens in that directory, drag-and-drop, clipboard image, fill modes, zoom and pan alignment. Adjust values with sliders or `−` / `+` buttons. Axes without cropping room are disabled until zoomed.
- **Filters**: dim, brightness, blur, glow, one-click presets, and optional analysis of a file-imported background. Changing the background never changes filters.
- **Animation**: particle kind, density, speed and an independent light streak overlay. Hiding animation keeps your settings; particles and background stay independent.
- **Mascot**: the bottom-left cat-girl card can be shown or hidden; customize its name (defaults to the current OpenCode default main agent name) and add, edit, remove or reset moods with their own texts. Click it to cycle states. It is independent of background visibility.

Open `/anime-settings` in OpenCode Desktop to configure the plugin. The plugin keeps the `anime-ui` store ID and is compatible with settings saved by earlier versions.

## Background base directory

In **Background**, fill `背景图基地址（必填）` with an absolute directory path from your machine (for example the full folder path copied from your file manager), or click **选择文件夹…**. The path is stored globally — it does not depend on which project is open in OpenCode Desktop, and there is no default value. After saving, the plugin checks that the directory exists and lists up to 200 image files (PNG/JPG/JPEG/WebP/GIF); click a filename to apply it, or click **检查目录** to re-check.

Once the base directory is valid, clicking **自定义图片** (when no custom background is loaded yet) or **选择自定义图片…** opens the native file picker directly in that directory to choose a custom background. If no base directory is set, or it is not an existing folder, every attempt to set a custom image — picking, dropping, or pasting — shows a prompt asking you to fill in a valid base directory first.

Because the base directory can be anywhere on disk, this feature uses the host `process` capability to run small helper commands (PowerShell on Windows; shell/osascript on macOS and Linux, best effort). The helper only validates/lists the configured folder and copies the chosen image into the plugin's temporary directory; the image is then decoded and saved to plugin storage like any imported background. Only image files up to 12 MiB are accepted.

## Mascot customization

In **Mascot**, the name field starts with the current OpenCode default main agent name (read from the active composer's agent via `Composer.Agent()`, falling back to `oioi`). Edit it and click **保存名字** (or press Enter) to save a custom name; clear the field and save to follow the default agent name again.

Below it, each state row has a state name, its text, **保存** and **删除** buttons. **添加状态** appends a new state and **恢复默认状态** restores the built-in states (犯困, 星星眼, 得意, 想吃鱼 and their quotes). Up to 24 states are kept; at least one state remains. Clicking the mascot cycles through the configured states in order, and all changes are saved in the plugin settings.

## Install

Copy or clone this folder into your OpenCode plugins directory, for example as a directory junction on Windows:

```powershell
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.config\opencode\plugins" | Out-Null
New-Item -ItemType Junction -Path "$env:USERPROFILE\.config\opencode\plugins\anime-ui" -Target "<path-to-this-folder>"
```

Restart OpenCode Desktop and confirm the plugin once in the **Enable plugin "Anime UI"?** prompt. Changes to plugin files require a one-time confirmation again. The plugin requests the `shaders`, `clipboard-read`, and `process` capabilities.

## Behavior

| Control | Effect |
|---|---|
| Show background | Toggles background visibility only. Other sections remain configurable while hidden. |
| Image selection | Switches the image only and preserves framing and filters. Custom image appears only when an image is available. |
| Import file / drop | Requires a valid base directory. The picker opens in the base directory; applies and saves the image. Cancelled or failed loads keep the current state. |
| Paste temporary image | Requires a valid base directory. Applies a clipboard image for the current run only; does not analyze filters. |
| Fill mode / zoom | Controls how the image fits the window and the crop area. |
| Pan controls | Move only in directions with available room. Center moves both axes; reset restores cover, 1.00× and center. |
| Filter sliders and presets | Change only filter values. Analyze current file image is enabled only for a file-imported background. |
| Show animation / light streak | The first hides the whole animation overlay; the second toggles only the light streaks. |
| Particle kind / density / speed | Control shape, visible count and motion independently. Zero density hides particles; zero speed freezes them. |
| Show mascot | Shows or hides the bottom-left mascot card. Clicking it switches to the next configured state and emits a particle burst. |
| Mascot name / states | Name defaults to the current OpenCode default main agent name; states and their texts can be added, edited, removed or reset. |

Custom files are limited to 12 MiB. Automatic pixel analysis supports JPG/PNG files up to 3 MiB and 2 megapixels; other files can be displayed and filtered manually. Clipboard images are kept for the current session only. The background base directory has no default and is required before setting a custom image.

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
