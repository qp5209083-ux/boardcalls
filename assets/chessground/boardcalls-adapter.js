import { Chessground } from "./chessground.js";

const roleNames = Object.freeze({ p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" });
const instances = new WeakMap();

export function squareToKey(square) {
  if (!square || !Number.isInteger(square.row) || !Number.isInteger(square.col)) return null;
  if (square.row < 0 || square.row > 7 || square.col < 0 || square.col > 7) return null;
  return `${"abcdefgh"[square.col]}${8 - square.row}`;
}

export function keyToSquare(key) {
  if (!/^[a-h][1-8]$/.test(String(key || ""))) return null;
  return { row: 8 - Number(key[1]), col: key.charCodeAt(0) - 97 };
}

export function boardToFen(board) {
  const placement = board.map(row => {
    let empty = 0;
    let fen = "";
    for (const piece of row) {
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty) {
        fen += empty;
        empty = 0;
      }
      const symbol = piece.type;
      fen += piece.color === "w" ? symbol.toUpperCase() : symbol;
    }
    return fen + (empty || "");
  }).join("/");
  return `${placement} w - - 0 1`;
}

export function movesToDests(moves = []) {
  const dests = new Map();
  for (const move of moves) {
    const from = squareToKey(move.from);
    const to = squareToKey(move.to);
    if (!from || !to) continue;
    const current = dests.get(from) || [];
    if (!current.includes(to)) current.push(to);
    dests.set(from, current);
  }
  return dests;
}

function colorName(color) {
  return color === "b" ? "black" : "white";
}

function moveKeys(move) {
  if (!move?.from || !move?.to) return undefined;
  return [squareToKey(move.from), squareToKey(move.to)].filter(Boolean);
}

export class BoardCallsChessground {
  constructor(element, props, callbacks = {}) {
    this.element = element;
    this.callbacks = callbacks;
    this.premoveResetKey = props.premoveResetKey;
    const NativeResizeObserver = window.ResizeObserver;
    if (NativeResizeObserver) {
      const adapter = this;
      window.ResizeObserver = class extends NativeResizeObserver {
        constructor(callback) {
          super(callback);
          adapter.resizeObserver = this;
        }
      };
    }
    try {
      this.api = Chessground(element, this.config(props));
    } finally {
      if (NativeResizeObserver) window.ResizeObserver = NativeResizeObserver;
    }
  }

  config(props) {
    const listenerCapable = Boolean(props.interactive);
    const interactive = listenerCapable && !props.disabled;
    const premove = interactive && props.turn !== props.playerColor;
    const dests = movesToDests(props.moves);
    const duration = Number(props.animationDuration) || 0;
    return {
      fen: props.fen || boardToFen(props.board),
      orientation: colorName(props.orientation),
      turnColor: colorName(props.turn),
      check: props.checkColor ? colorName(props.checkColor) : false,
      lastMove: moveKeys(props.lastMove),
      selected: squareToKey(props.selected),
      coordinates: false,
      coordinatesOnSquares: false,
      autoCastle: false,
      viewOnly: !listenerCapable,
      disableContextMenu: false,
      blockTouchScroll: true,
      highlight: {
        lastMove: true,
        check: true,
        custom: props.squareClasses || new Map()
      },
      animation: {
        enabled: duration >= 70,
        duration
      },
      movable: {
        free: false,
        color: interactive ? colorName(props.playerColor) : "both",
        dests: premove ? new Map() : dests,
        showDests: props.showDests !== false,
        rookCastle: false,
        events: {
          after: (from, to) => {
            if (this.api?.state?.stats?.dragged) this.callbacks.onDragMove?.(keyToSquare(from), keyToSquare(to));
          }
        }
      },
      premovable: {
        enabled: premove,
        showDests: props.showDests !== false,
        castle: true,
        customDests: dests,
        events: {
          set: (from, to) => {
            this.callbacks.onPremove?.(keyToSquare(from), keyToSquare(to));
          }
        }
      },
      predroppable: { enabled: false },
      draggable: {
        enabled: interactive,
        distance: 6,
        autoDistance: false,
        showGhost: true,
        deleteOnDropOff: false
      },
      selectable: { enabled: interactive },
      events: {
        select: key => this.callbacks.onSelect?.(keyToSquare(key))
      },
      drawable: {
        enabled: false,
        visible: false,
        eraseOnClick: false,
        shapes: [],
        autoShapes: []
      }
    };
  }

  update(props, callbacks = this.callbacks) {
    this.callbacks = callbacks;
    if (props.cancelPremove || props.premoveResetKey !== this.premoveResetKey) this.api.cancelPremove();
    this.premoveResetKey = props.premoveResetKey;
    this.api.set(this.config(props));
  }

  destroy() {
    this.resizeObserver?.disconnect();
    this.api.destroy();
    instances.delete(this.element);
  }
}

export function syncChessground(element, props, callbacks) {
  if (!element) return null;
  let instance = instances.get(element);
  if (!instance) {
    instance = new BoardCallsChessground(element, props, callbacks);
    instances.set(element, instance);
    return instance;
  }
  instance.update(props, callbacks);
  return instance;
}

export function destroyChessgrounds(root = document) {
  root.querySelectorAll(".boardcalls-chessground").forEach(element => instances.get(element)?.destroy());
}
