# BoardCalls chess piece sprites

The five SVG sprite sheets in this directory are original BoardCalls project assets created for this repository:

- `classic-realistic.svg`
- `minimal.svg`
- `tournament.svg`
- `luxury.svg`
- `futuristic.svg`

The supplied chess imagery was used as visual direction only. Every shipped silhouette was redrawn as an original, scalable BoardCalls vector; no third-party artwork, raster sheet, or font outline is embedded.

Each sprite uses a `100 × 600` viewBox with six consistently centered `100 × 100` roles in this order: pawn, knight, bishop, rook, queen, king. The same sprite drives both the live Chessground board and Settings previews. CSS applies each scalable role silhouette to white and black, providing all 12 required color/role variants without duplicating files.

The sprites are governed by the same copyright and licensing terms as the BoardCalls source repository.
