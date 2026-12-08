// Wires drag (from a tile's header) and bottom-right corner resize onto the
// tiles already inside a wall, using interact.js. It attaches to the existing
// elements rather than wrapping them, so the players inside never remount.
//
// interact.js is loaded on demand: it touches `window`, and phones never need
// it. Kept out of components so the React Compiler can still optimize them.

export type TileHandleKind = "drag" | "resize"

export type TileHandleCallbacks = {
  // Returns false to cancel, e.g. when the tile can't be measured.
  onStart: (kind: TileHandleKind, channelId: string) => boolean
  // Pointer offset in pixels from where it went down.
  onMove: (dx: number, dy: number) => void
  onEnd: () => void
}

type HandleEvent = {
  target: Element
  client: { x: number; y: number }
  clientX0: number
  clientY0: number
  interaction: { stop: () => void }
}

// Returns a cleanup that detaches the handles, even if interact.js is still
// loading.
export function attachTileHandles(wall: HTMLElement, callbacks: TileHandleCallbacks) {
  let cancelled = false
  let unset: (() => void) | null = null

  void import("interactjs").then(({ default: interact }) => {
    if (cancelled) {
      return
    }

    const start = (kind: TileHandleKind) => (event: HandleEvent) => {
      const channelId = (event.target as HTMLElement).dataset.channelId
      if (!channelId || !callbacks.onStart(kind, channelId)) {
        event.interaction.stop()
      }
    }
    const move = (event: HandleEvent) =>
      callbacks.onMove(event.client.x - event.clientX0, event.client.y - event.clientY0)
    const end = () => callbacks.onEnd()

    const interactable = interact("[data-tile]", { context: wall })
      .styleCursor(false)
      .draggable({
        allowFrom: "[data-drag-handle]",
        ignoreFrom: "button, a, input",
        listeners: { start: start("drag"), move, end },
      })
      .resizable({
        edges: { right: "[data-resize-handle]", bottom: "[data-resize-handle]" },
        listeners: { start: start("resize"), move, end },
      })
    unset = () => interactable.unset()
  })

  return () => {
    cancelled = true
    unset?.()
  }
}
