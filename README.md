# RPG Battle Mat

A 3D battle mat for tabletop role-playing games that runs in a web browser.
Put it on the TV at the table, drop in characters, monsters, buildings and
terrain from the library, and move them around as the game goes.

## What it does today

- **3D table** with a square or hex grid, chosen per map from the board menu
  (each square or hex is 5 ft; the sample camp uses hexes). Rotate, tilt, pan and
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
- **TV window**: opens the players' view in its own window that follows the
  GM window live (pieces, fog, map, animations, dice). Drag it onto the TV or
  second monitor and press Full screen (or double-click it). Hidden pieces and
  pieces under fog are not drawn. **TV mode** does the same in the GM window
  itself.
- **Players on their own devices**: press **Players** → *Open the room* and
  give players the room code (or the link). On `player.html` each player
  joins with their name and gets the players' map, a view through their
  character's eyes (drag to look around), their character's portrait and a
  character sheet. They can move and turn the pieces whose *Controlled by*
  name matches theirs. Devices talk directly over the local network
  (WebRTC via [PeerJS](https://peerjs.com)); the free PeerJS server is only
  used to find each other, so the internet is needed to connect. Hidden
  pieces, pieces under fog, GM notes and other players' sheets are never
  sent.
- **Character sheets** laid out like the 5th edition sheet (main page,
  details and spells), with modifiers, saves, skills, proficiency bonus,
  initiative, passive Perception and spell DC worked out automatically, plus
  conditions. The GM sees HP, AC and conditions in the details panel and can
  open the full sheet.
- **Saving**: the scene saves automatically in the browser. Named scenes can
  be saved and reopened, and exported to or imported from a `.json` file.
- Undo and redo for every change.
- **Table tools** (step 4):
  - **Fog of war** (`F`): paint squares hidden or revealed. The GM sees a dark
    tint; in TV mode fog is solid black and pieces under it aren't drawn.
  - **Measuring** (`M`): ruler, plus circle, cone and square spell areas with
    the squares they cover highlighted. Diagonals count 5 ft, 5/10 ft, or
    exact distance. On hexes every step counts 5 ft.
  - **Map pictures**: put a picture (for example a downloaded battle map)
    under the grid from the board menu. Set columns and rows to match the
    map's own squares.
  - **Dice** (`R`): d4 to d100, advantage and disadvantage, or any expression
    like `2d6+3` or `4d6kh3`. Rolls that aren't secret throw big 3D dice onto
    the map (on the TV window and players' screens too) that land showing the
    rolled numbers, then the total shows. Untick "3D dice" for just the total.
- **Solid pieces**: tick "Solid" on a piece (crates, barrels, chests, walls
  and rocks start solid) and anything moved onto it stands on top instead of
  sharing its space. Stacks settle back down when a piece underneath moves.
- **Your own assets** (step 2): import 3D models (`.glb`, `.gltf`, `.fbx`, `.obj`),
  pictures (as a standing figure, round token or floor tile) or a whole `.zip`
  asset pack. Imported assets are kept in the browser, can be renamed,
  recategorised, resized, scaled and turned, and can be exported as a pack.
  Exported scene files include the imported assets they use.
- **Animated models**: animations that come with a model (glTF or FBX, for
  example from Mixamo) play on the map. An idle animation plays by default;
  each piece can loop a different one or stand still, and the ▶ buttons in the
  piece panel play an animation once (attack, cast…) before going back. More
  animation files for the same character (Mixamo "without skin" downloads)
  can be added from the asset's ✎ editor, or imported in the same folder or
  `.zip` as the model. Walk and run cycles are kept on their square.

Press **?** in the app for the full list of controls.

## Running it

It is a static site with no build step.

- **Online:** enable GitHub Pages for this repository (Settings → Pages →
  Deploy from a branch → `main`, folder `/ (root)`). It will be served at
  `https://ryanbeem.github.io/rpg/`.
- **On your computer:** from this folder run `python3 -m http.server 8000`,
  then open <http://localhost:8000>. (Opening `index.html` directly from disk
  won't work, because browsers block JavaScript modules on `file://` pages.)

## Asset packs

Good free sources of low-poly models in `.glb` / `.gltf` format include
[Kenney](https://kenney.nl/assets) and [Quaternius](https://quaternius.com)
(both CC0). Download a pack's `.zip` and drop it on the library: every model
inside becomes an asset in a category named after the pack. When a pack has
the same model in several formats, the `.glb` is used. Models using Draco or
meshopt compression aren't supported yet.

A pack exported with **Export pack** is a `.zip` with a `pack.json` that keeps
names, categories, sizes and settings, so it imports exactly as it was.

## Layout

| Path | What it is |
| --- | --- |
| `index.html`, `css/style.css` | Page and styling |
| `js/state.js` | The table state: board settings and every piece. Saving, undo |
| `js/grid.js` | Square and hex grids: snapping, distances, fog cells, grid lines |
| `js/assets.js` | The starter models and the asset registry |
| `js/library.js` | Importing, storing (IndexedDB), editing and exporting your own assets |
| `js/thumbs.js` | Library thumbnails |
| `js/stacking.js` | Solid pieces and stacking |
| `js/tools.js` | Fog brush and measuring tool |
| `tv.html`, `js/tv.js`, `js/link.js` | The TV window and how windows on the same computer stay in step |
| `player.html`, `js/player.js`, `js/host.js`, `js/net.js` | The player page, and the GM's side of player connections |
| `js/sheet.js` | Character sheets |
| `js/dice3d.js` | The 3D dice |
| `js/dice.js` | Dice expressions and rolling |
| `js/board.js` | The 3D scene: camera, lights, mat, and drawing the pieces |
| `js/interaction.js` | Mouse, touch and keyboard |
| `js/ui.js` | Library, piece list and the selected-piece panel |
| `js/main.js` | Wires it together: toolbar, saving, TV mode |
| `js/demo.js` | The demo scene shown on first open |
| `vendor/three/` | [three.js](https://threejs.org) r160 and the loaders it needs (MIT licence), included so the app has no outside dependencies |
| `vendor/fflate/` | [fflate](https://github.com/101arrowz/fflate) 0.8.2 (MIT licence) for reading and writing .zip packs |
| `vendor/peerjs/` | [PeerJS](https://peerjs.com) 1.5.4 (MIT licence) for player connections |

Everything on the map comes from `TableState`, so the later steps (shared
online tables, permissions, chat) only need to sync that object.

## Roadmap

1. ~~Table prototype~~
2. ~~Asset library and imports~~
3. Online play (paused; Discord for now): room codes, GM / public / player-owned assets, public and private chat, voice
4. ~~Table tools: fog of war, measuring, map backgrounds, dice~~
5. Later: character sheets with stats and status effects
