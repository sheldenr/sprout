<h1 align="center">Sprout</h1>

<p align="center">Simple customizable New Tab page that organizes your bookmarks into an obsidian-like graph view.</p>

![Sprout Screenshot](screenshot.gif)

## Features

- **Live Bookmarks Graph** — Visualizes your browser bookmark tree with folder nodes, bookmark nodes, and optional shared-domain links, with folder scoping, max-node cap, hover neighbor isolation, 1-hop Local Graph focus, and node pinning.
- **Minimal HUD** — Top clock & date (`12h`/`24h`, seconds, AM/PM, and visibility toggles), bottom-left Open-Meteo weather chip (`°C`/`°F`, city search, geolocation), and centered single-line quotes with inline editing.
- **Docked Settings Sidebar** — Gear trigger in the bottom-right pushes the canvas cleanly to adjust typography, background and accent colors, folder node coloring, pure achromatic mode, directional arrows, text fade, node/link sizing, filters, and physics forces.

## Usage

Sprout is a zero-build WebExtension—no dependencies or build step required.

### Chromium / Chrome / Brave / Edge

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select this extension folder (`sprout`).
4. Open a new tab (`Ctrl/Cmd + T`).

> Note: Chromium may show a harmless notice about `browser_specific_settings` in `manifest.json`; that key is used by Firefox and safely ignored by Chromium.

### Firefox (109+)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `manifest.json` inside this extension folder.
4. Open a new tab (`Ctrl/Cmd + T`).

### Local Preview

Serve this folder over HTTP (for example `python3 -m http.server`) and open `newtab.html` to preview Sprout outside a browser extension context using the built-in sample bookmark tree.

## Shortcuts

| Input | Action |
|---|---|
| `/` | Open Settings and focus node filter |
| `F` | Fit graph to viewport |
| `Space` | Reheat physics simulation |
| `Right-click node` | Context menu (Open, Inspect, 1-Hop, Pin) |
| `Esc` | Close open popover/menu, exit 1-hop local graph, or deselect |
