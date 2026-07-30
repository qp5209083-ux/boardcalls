# BoardCalls chess pieces

BoardCalls uses one permanent set of 12 color-specific SVG pieces traced directly from the supplied BoardCalls reference artwork. The runtime assets are the six role files under `boardcalls-default/white/` and the corresponding six files under `boardcalls-default/black/`.

Every file has a transparent `0 0 100 100` viewBox and contains only vector paths. The color-specific files preserve the reference outlines, white cutouts, fills, highlights, and shadows directly instead of recoloring a shared silhouette with CSS masks.

The 100×100 viewBoxes reserve transparent padding so pawns occupy 73% of a square, normal pieces 80%, and kings and queens 84%, all on a common 93% baseline.

No raster image, embedded PNG, font outline, filter, clip, script, remote resource, or third-party chess set is included. Every final asset contains only vector paths. The same assets render across Chessground, dragged pieces, captured pieces, promotion choices, and appearance previews.

The assets are governed by the same copyright and licensing terms as the BoardCalls source repository.
