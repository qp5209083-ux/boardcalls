# BoardCalls chess pieces

BoardCalls uses the 12 color-specific SVG pieces traced from the supplied BoardCalls reference artwork. The permanent runtime assets are `white-pawn.svg`, `white-knight.svg`, `white-bishop.svg`, `white-rook.svg`, `white-queen.svg`, `white-king.svg`, and the corresponding six `black-*.svg` files.

Every file has a transparent `0 0 100 100` viewBox and contains only vector paths. The color-specific files preserve the reference outlines, white cutouts, fills, highlights, and shadows directly instead of recoloring a shared silhouette with CSS masks.

No raster image, embedded PNG, font outline, gradient, filter, clip, script, remote resource, or third-party chess set is included. The same assets render across Chessground, captured pieces, promotion choices, and appearance previews.

The assets are governed by the same copyright and licensing terms as the BoardCalls source repository.
