# BoardCalls chess piece assets

The six piece-set directories in this folder contain original BoardCalls project assets:

- `classic-realistic/`
- `minimal/`
- `tournament/`
- `luxury/`
- `futuristic/`
- `heritage/`

The supplied chess imagery was used as visual direction only. Every shipped silhouette was redrawn as an original, scalable BoardCalls vector; no third-party artwork, raster sheet, or font outline is embedded.

Each directory provides six transparent `100 × 100` role files: `pawn.svg`, `knight.svg`, `bishop.svg`, `rook.svg`, `queen.svg`, and `king.svg`. Shared metadata in `piece-sets.js` supplies those exact paths to both the live Chessground board and Settings previews. CSS colors every role for white and black, providing all 12 functional variants per set without a combined live sprite sheet.

The assets are governed by the same copyright and licensing terms as the BoardCalls source repository.
