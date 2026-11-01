# COSMOS STUDIO

**Interactive 3D Planet & Galaxy Explorer** — create, customise and explore planets, gas giants, moons, stars, spiral galaxies and nebulae directly in the browser.

- No backend, database, login, API keys or AI services.
- Pure HTML5 + CSS3 + vanilla JavaScript + [Three.js](https://threejs.org) (WebGL).
- Every texture is generated procedurally in the browser with the Canvas API.
- Scenes are saved to `localStorage`.

## Quick start

**Option A — just open it.** Double-click `index.html`. The app scripts are plain scripts, so it works from disk (`file://`). An internet connection is needed once to load Three.js from the jsDelivr CDN.

**Option B — local server (recommended for development).**

```bash
cd cosmos-studio
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static server works (`npx serve`, VS Code Live Server, …).

## Deploy to GitHub Pages

1. Create a repository and push the contents of this folder (so `index.html` sits at the repository root).
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, choose `main` and `/ (root)`, then **Save**.
3. After a minute the site is live at `https://<your-username>.github.io/<repository>/`.

No build step is required.

## Features

| Area | What you can do |
|---|---|
| **Objects** | Add terrestrial planets, gas giants, moons, stars, spiral galaxies and nebulae. Select (click in the viewport or the hierarchy), duplicate, reset to defaults, delete. The hierarchy shows what orbits what. |
| **Transform** | Position X/Y/Z, rotation X/Y/Z (axial tilt), uniform scale, spin speed. Drag a *selected* object in the viewport to move it (for orbiting objects this changes orbit radius/phase). |
| **Orbits** | Any object can orbit any other (planets around stars, moons around planets, moons of moons). Radius, speed, inclination, phase. Loops are prevented. |
| **Material** | Base and secondary colour, roughness, metalness, opacity, emissive intensity, glow intensity and colour, planetary rings (colour, opacity). |
| **Textures** | Earth-like, volcanic (with glowing lava emissive map), ice, desert, ocean, gas-giant bands, procedural noise, or solid colour. "New variation" re-seeds the noise. |
| **Galaxies / nebulae** | Core/arm colours, opacity, brightness, particle size, number of spiral arms. |
| **Lighting** | Ambient, directional (azimuth/elevation), point light (can be attached to a star so it follows it), global fresnel rim lighting, per-object atmospheric glow / star corona. Colour and intensity for each. |
| **Shadows & reflections** | Real-time shadow mapping from the directional and point lights (planets and rings cast and receive), shadow intensity, PBR materials with an environment map generated from the current background for reflections. |
| **Environment** | Presets (Deep space, Violet nebula, Cyan drift, Silent void), background colour, nebula background strength and colours, background glow, star density/brightness/size, atmospheric fog. |
| **Animation** | Play/pause, global speed, planet rotation, orbits, ring rotation, galaxy rotation, nebula movement, star twinkling, orbit paths. One `requestAnimationFrame` loop. |
| **Camera** | 360° orbit, pan, zoom, azimuth/elevation/distance/FOV sliders, look-at point sliders, focus on selection, reset. All transitions are damped. |
| **Configurations** | Save named scenes, load or delete them later (stored in this browser's `localStorage`). |

### Controls

| Input | Action |
|---|---|
| Left-drag | Orbit camera |
| Right-drag / Shift-drag / middle-drag | Pan |
| Scroll wheel | Zoom |
| Click | Select object (click empty space to deselect) |
| Drag a selected object | Move it |
| Double-click | Focus camera on object |
| One finger (touch) | Orbit |
| Two fingers (touch) | Pinch-zoom and pan |
| `Space` | Play / pause |
| `F` | Focus selected |
| `R` | Reset camera |
| `Delete` / `Backspace` | Delete selected |
| `Esc` | Deselect |

## Project structure

```
cosmos-studio/
├── index.html        # Layout, import map for Three.js, script loader
├── css/style.css     # Glassmorphism UI, responsive layout
├── js/
│   ├── main.js       # Bootstrap, selection/raycasting, drag-to-move, shortcuts, default scene, configs
│   ├── scene.js      # Renderer, background/nebula/glow shader, starfield, fog, reflection env map
│   ├── camera.js     # Damped orbit camera rig with mouse, wheel and touch input
│   ├── objects.js    # Object manager: build/update/duplicate/reset/delete/serialise, orbits
│   ├── materials.js  # Procedural Canvas textures, texture cache, rim-light & atmosphere shaders
│   ├── lighting.js   # Ambient, directional, point and rim lighting; shadows
│   ├── animations.js # requestAnimationFrame loop and animation settings
│   ├── controls.js   # Object panel and inspector UI
│   └── storage.js    # localStorage save/load
└── README.md
```

Scripts are loaded in that dependency order by a small module in `index.html`, which first imports Three.js (`three@0.170.0`) from the CDN and exposes it as `window.THREE`. To work fully offline, download `three.module.js` into the project and point the import map at the local file.

## Performance notes

- One shared sphere, ring and orbit-circle geometry for all objects.
- Procedural textures are cached by (type, colours, seed) and reference-counted; they are disposed when no object uses them. Rapid colour changes are coalesced before regenerating.
- Geometries, materials and textures are disposed when objects are deleted, reset or a configuration is loaded.
- Device pixel ratio is capped at 2; the sky and starfield follow the camera instead of being huge geometry.
- The reflection environment map is regenerated only after background settings stop changing.

## Browser support

Recent Chrome, Edge, Firefox and Safari on desktop and mobile (WebGL 2 and ES modules / import maps required). Saving needs `localStorage`, which some private-browsing modes disable.

The app instance is exposed as `Cosmos.app` in the browser console for debugging.
