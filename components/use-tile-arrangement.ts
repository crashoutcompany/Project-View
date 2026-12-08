"use client"

import * as React from "react"

import {
  moveRect,
  rectsFromBoxes,
  resizeRect,
  type PlacedTile,
  type StreamLayout,
  type TileRect,
  type WallSize,
} from "@/lib/stream-layout"
import { attachTileHandles, type TileHandleKind } from "@/lib/tile-handles"

type Interaction = {
  kind: TileHandleKind
  channelId: string
  start: TileRect
  rects: Record<string, TileRect>
  order: string[]
}

// Where every tile is on screen right now, as rects of the wall.
function measureTiles(wall: HTMLElement, size: WallSize) {
  const origin = wall.getBoundingClientRect()
  const boxes: Record<string, { left: number; top: number; width: number; height: number }> = {}
  wall.querySelectorAll<HTMLElement>("[data-tile]").forEach((tile) => {
    const box = tile.getBoundingClientRect()
    if (tile.dataset.channelId) {
      boxes[tile.dataset.channelId] = {
        left: box.left - origin.left,
        top: box.top - origin.top,
        width: box.width,
        height: box.height,
      }
    }
  })
  return rectsFromBoxes(boxes, size)
}

type TileArrangementOptions = {
  wall: HTMLElement | null
  size: WallSize | null
  // Where tiles are now, or null while the CSS grid places them.
  placed: Record<string, PlacedTile> | null
  channelIds: string[]
  enabled: boolean
  onArrangementChange?: (layout: StreamLayout) => void
}

// Drag and corner resize for the wall's tiles. Returns what is being done
// right now, so the wall can cover the players until it ends.
export function useTileArrangement({
  wall,
  size,
  placed,
  channelIds,
  enabled,
  onArrangementChange,
}: TileArrangementOptions) {
  const [interacting, setInteracting] = React.useState<TileHandleKind | null>(null)
  const interactionRef = React.useRef<Interaction | null>(null)

  // Starting from a preset (or the grid) freezes where every tile is now into
  // a custom layout, so nothing jumps; the moved tile goes on top.
  const onStart = React.useEffectEvent((kind: TileHandleKind, channelId: string) => {
    if (!wall || !size || !onArrangementChange) {
      return false
    }

    const rects: Record<string, TileRect> = placed
      ? Object.fromEntries(Object.entries(placed).map(([id, { x, y, w, h }]) => [id, { x, y, w, h }]))
      : measureTiles(wall, size)
    const start = rects[channelId]
    if (!start) {
      return false
    }

    const back = placed ? Object.keys(placed).sort((a, b) => placed[a].z - placed[b].z) : channelIds
    const order = [...back.filter((id) => id !== channelId), channelId]
    interactionRef.current = { kind, channelId, start, rects, order }
    setInteracting(kind)
    onArrangementChange({ mode: "custom", rects, order })
    return true
  })

  // Offsets are from where the pointer went down, so a tile clamped at the
  // wall's edge never drifts away from the pointer.
  const onMove = React.useEffectEvent((dx: number, dy: number) => {
    const interaction = interactionRef.current
    if (!interaction || !size || !onArrangementChange) {
      return
    }

    const fx = dx / size.width
    const fy = dy / size.height
    const next =
      interaction.kind === "drag"
        ? moveRect(interaction.start, fx, fy)
        : resizeRect(interaction.start, fx, fy, size)
    interaction.rects = { ...interaction.rects, [interaction.channelId]: next }
    onArrangementChange({ mode: "custom", rects: interaction.rects, order: interaction.order })
  })

  const onEnd = React.useEffectEvent(() => {
    interactionRef.current = null
    setInteracting(null)
  })

  React.useEffect(() => {
    if (!enabled || !wall) {
      return
    }

    const detach = attachTileHandles(wall, { onStart, onMove, onEnd })
    return () => {
      detach()
      // Detaching mid-drag must not leave the cover up.
      onEnd()
    }
  }, [enabled, wall])

  return interacting
}
