# RPG Battle Mat

A 3D battle mat for tabletop role-playing games that runs in a web browser.
Put it on the TV at the table, drop in characters, monsters, buildings and
terrain from the library, and move them around as the game goes.

## What it does today (step 1)

- **3D table** with a square grid (each square is 5 ft). Rotate, tilt, pan and
  zoom, or switch to a straight-down view. Five surfaces: grassland, dungeon
  stone, desert, snow and tavern floor. The board size is adjustable.
- **Starter library** of 28 low-poly models built in code: heroes, monsters
  (up to a 3×3 dragon), animals, buildings, terrain and props.
- **Pieces** snap to the grid, turn in 45° steps, and creatures have a base
  with an arrow showing which way they face. Each piece has a name, who
  controls it (GM, Everyone or a player's name), a size, GM notes, and a
  "hidden from players" switch.
- **On the table** list of every piece with its grid square, controller and
  hidden status. Click one to select it and center the view.
- **TV mode**: full screen with no panels. Hidden pieces are not drawn.
- **Saving**: the scene saves automatically in the browser. Named scenes can
  be saved and reopened, and exported to or imported from a `.json` file.
- Undo and redo for every change.

Press **?** in the app for the full list of controls.

## Running it

It is a static site with no build step.

- **Online:** enable GitHub Pages for this repository (Settings → Pages →
  Deploy from a branch → `main`, folder `/ (root)`). It will be served at
  `https://ryanbeem.github.io/rpg/`.
- **On your computer:** from this folder run `python3 -m http.server 8000`,
  then open <http://localhost:8000>. (Opening `index.html` directly from disk
  won't work, because browsers block JavaScript modules on `file://` pages.)

## Layout

| Path | What it is |
| --- | --- |
| `index.html`, `css/style.css` | Page and styling |
| `js/state.js` | The table state: board settings and every piece. Saving, undo, grid maths |
| `js/assets.js` | The starter models and the asset registry |
| `js/board.js` | The 3D scene: camera, lights, mat, and drawing the pieces |
| `js/interaction.js` | Mouse, touch and keyboard |
| `js/ui.js` | Library, piece list and the selected-piece panel |
| `js/main.js` | Wires it together: toolbar, saving, TV mode |
| `js/demo.js` | The demo scene shown on first open |
| `vendor/three/` | [three.js](https://threejs.org) r160 (MIT licence), included so the app has no outside dependencies |

Everything on the map comes from `TableState`, so the later steps (shared
online tables, permissions, chat) only need to sync that object.

## Roadmap

1. ~~Table prototype~~ (this)
2. Asset library and imports: glTF/GLB model packs, your own models, images as standing tokens
3. Online play: room codes, GM / public / player-owned assets, public and private chat, voice
4. Table tools: fog of war, measuring, map backgrounds, dice
5. Later: character sheets with stats and status effects
