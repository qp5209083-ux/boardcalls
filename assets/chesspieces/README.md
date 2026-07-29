# BoardCalls chess piece assets

These six directories contain original BoardCalls project assets, drawn as flat vector families:

- `classic-realistic/` — BoardCalls Classic: balanced competitive Staunton forms.
- `minimal/` — Modern Minimal: simplified contemporary silhouettes.
- `tournament/` — Tournament Bold: broad, heavy forms for rapid recognition.
- `luxury/` — Scandinavian Line: tall Nordic contour drawings.
- `heritage/` — Ancient Heritage: layered historical forms and restrained cutouts.
- `futuristic/` — Geometric: angular abstract construction.

The supplied design reference was used only as visual direction. Every shipped silhouette was independently drawn as an original BoardCalls vector; no proprietary chess-site artwork, third-party vector, raster image, font outline, gradient, texture, or embedded metadata is included.

Each directory provides six transparent files with a consistent `0 0 100 100` viewBox: `pawn.svg`, `knight.svg`, `bishop.svg`, `rook.svg`, `queen.svg`, and `king.svg`. Shared metadata in `piece-sets.js` supplies those exact paths to both the live Chessground board and Settings previews. CSS applies the white and black finishes, providing all 12 functional variants per set without a combined live sprite sheet.

The assets are governed by the same copyright and licensing terms as the BoardCalls source repository.
