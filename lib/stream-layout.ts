// Desktop wall arrangements. "grid" is the CSS grid the wall always had; the
// rest place every tile absolutely, so switching between them only changes
// each tile's CSS and never moves a player in the DOM (iframes don't reload).
//
// Rects are fractions of the wall, so an arrangement survives a window
// resize. Nothing here is saved: a reload starts from the grid again.

import { VIDEO_ASPECT } from "@/lib/grid-pack"

export const LAYOUT_PRESETS = ["grid", "theater", "pip"] as const
export type LayoutPreset = (typeof LAYOUT_PRESETS)[number]

// x, y, w, h as fractions (0 to 1) of the wall's width and height.
export type TileRect = { x: number; y: number; w: number; h: number }

// A rect plus its stacking order (1 is the back).
export type PlacedTile = TileRect & { z: number }

export type StreamLayout =
  | { mode: "grid" }
  // The big tile: the stream that had focus when the preset was picked.
  | { mode: "theater" | "pip"; primaryId: string | null }
  // Dragged or resized by hand. `order` runs back to front.
  | { mode: "custom"; rects: Record<string, TileRect>; order: string[] }

export const GRID_LAYOUT: StreamLayout = Object.freeze({ mode: "grid" })

export type WallSize = { width: number; height: number }

type ResolveOptions = {
  // Height of the strip above each player, in pixels.
  headerHeight: number
  // Space between tiles, in pixels.
  gap?: number
}

// Below these a tile can't be dragged or resized any smaller, in pixels.
export const MIN_TILE_WIDTH = 160
export const MIN_TILE_HEIGHT = 120

// Space around the picture-in-picture tiles, in pixels.
const PIP_MARGIN = 12

function primaryOf(ids: string[], primaryId: string | null) {
  return primaryId && ids.includes(primaryId) ? primaryId : ids[0]
}

function toFractions(
  tile: { x: number; y: number; w: number; h: number; z: number },
  size: WallSize
): PlacedTile {
  return {
    x: tile.x / size.width,
    y: tile.y / size.height,
    w: tile.w / size.width,
    h: tile.h / size.height,
    z: tile.z,
  }
}

// Width of a tile whose 16:9 player plus header fits in the given box.
function fit169(width: number, height: number, headerHeight: number) {
  return Math.max(0, Math.min(width, (height - headerHeight) * VIDEO_ASPECT))
}

// One big tile on top and the rest in a strip of equal 16:9 tiles below it.
function theater(ids: string[], primaryId: string, size: WallSize, { headerHeight, gap = 0 }: ResolveOptions) {
  const rest = ids.filter((id) => id !== primaryId)
  const placed: Record<string, PlacedTile> = {}

  if (rest.length === 0) {
    placed[primaryId] = { x: 0, y: 0, w: 1, h: 1, z: 1 }
    return placed
  }

  // The strip takes at most a third of the height.
  const fromWidth = (size.width - gap * (rest.length - 1)) / rest.length
  const smallWidth = Math.floor(fit169(fromWidth, size.height / 3, headerHeight))
  const smallHeight = Math.round(smallWidth / VIDEO_ASPECT) + headerHeight
  const stripWidth = smallWidth * rest.length + gap * (rest.length - 1)
  const stripLeft = (size.width - stripWidth) / 2
  const mainHeight = size.height - smallHeight - gap
  const mainWidth = fit169(size.width, mainHeight, headerHeight)

  placed[primaryId] = toFractions(
    { x: (size.width - mainWidth) / 2, y: 0, w: mainWidth, h: mainHeight, z: 1 },
    size
  )
  rest.forEach((id, index) => {
    placed[id] = toFractions(
      {
        x: stripLeft + index * (smallWidth + gap),
        y: size.height - smallHeight,
        w: smallWidth,
        h: smallHeight,
        z: 1,
      },
      size
    )
  })
  return placed
}

// The primary stream fills the wall; the rest float in a row along the
// bottom-right corner, over it but never over each other.
function pictureInPicture(ids: string[], primaryId: string, size: WallSize, { headerHeight }: ResolveOptions) {
  const rest = ids.filter((id) => id !== primaryId)
  const placed: Record<string, PlacedTile> = {
    [primaryId]: { x: 0, y: 0, w: 1, h: 1, z: 1 },
  }

  if (rest.length === 0) {
    return placed
  }

  const fromWidth = Math.min(size.width * 0.24, (size.width - PIP_MARGIN * (rest.length + 1)) / rest.length)
  const smallWidth = Math.floor(fit169(fromWidth, size.height * 0.35, headerHeight))
  const smallHeight = Math.round(smallWidth / VIDEO_ASPECT) + headerHeight

  // Right to left, so the first of the rest sits in the corner.
  rest.forEach((id, index) => {
    placed[id] = toFractions(
      {
        x: size.width - PIP_MARGIN - (index + 1) * smallWidth - index * PIP_MARGIN,
        y: size.height - PIP_MARGIN - smallHeight,
        w: smallWidth,
        h: smallHeight,
        z: 2,
      },
      size
    )
  })
  return placed
}

export function overlaps(a: TileRect, b: TileRect) {
  // A hair of tolerance, so tiles that only share an edge don't count.
  const epsilon = 1e-6
  return (
    a.x < b.x + b.w - epsilon &&
    b.x < a.x + a.w - epsilon &&
    a.y < b.y + b.h - epsilon &&
    b.y < a.y + a.h - epsilon
  )
}

// Candidate widths for a new tile, as a fraction of the wall's width.
const FREE_SPOT_WIDTHS = [1 / 3, 1 / 4, 1 / 5, 1 / 6]
// Positions are tried on a 48 by 48 grid of the wall.
const FREE_SPOT_STEPS = 48

// The first spot, scanning rows top to bottom, where a 16:9 tile fits without
// touching any placed tile. Tries smaller tiles before giving up with null.
export function findFreeSpot(placed: TileRect[], size: WallSize, headerHeight: number): TileRect | null {
  for (const w of FREE_SPOT_WIDTHS) {
    const h = Math.min(1, (w * size.width) / VIDEO_ASPECT / size.height + headerHeight / size.height)
    for (let row = 0; row / FREE_SPOT_STEPS + h <= 1 + 1e-9; row += 1) {
      for (let column = 0; column / FREE_SPOT_STEPS + w <= 1 + 1e-9; column += 1) {
        const candidate = { x: column / FREE_SPOT_STEPS, y: row / FREE_SPOT_STEPS, w, h }
        if (!placed.some((rect) => overlaps(rect, candidate))) {
          return candidate
        }
      }
    }
  }
  return null
}

// Hand-placed tiles keep their rects; a stream added since gets the first free
// spot. With no room, the hand-placed tiles shrink toward the top-left corner,
// keeping their arrangement, until the new streams fit. Only if even that
// fails (null) does the wall fall back to the grid, rather than stacking
// tiles on top of each other.
const MAKE_ROOM_SCALES = [1, 0.85, 0.75, 2 / 3, 0.5]

function placeMissing(kept: Record<string, TileRect>, missing: string[], size: WallSize, headerHeight: number) {
  for (const scale of MAKE_ROOM_SCALES) {
    const rects: Record<string, TileRect> = {}
    for (const [id, rect] of Object.entries(kept)) {
      rects[id] = { x: rect.x * scale, y: rect.y * scale, w: rect.w * scale, h: rect.h * scale }
    }

    const fits = missing.every((id) => {
      const spot = findFreeSpot(Object.values(rects), size, headerHeight)
      if (spot) {
        rects[id] = spot
      }
      return spot !== null
    })
    if (fits) {
      return rects
    }
  }
  return null
}

function custom(
  layout: Extract<StreamLayout, { mode: "custom" }>,
  ids: string[],
  size: WallSize,
  headerHeight: number
) {
  const present = new Set(ids)
  const ordered = new Set(layout.order)
  const order = [
    ...layout.order.filter((id) => present.has(id) && layout.rects[id]),
    ...ids.filter((id) => !ordered.has(id) || !layout.rects[id]),
  ]
  const kept: Record<string, TileRect> = {}
  for (const id of ids) {
    if (layout.rects[id]) {
      kept[id] = layout.rects[id]
    }
  }

  const rects = placeMissing(
    kept,
    ids.filter((id) => !kept[id]),
    size,
    headerHeight
  )
  if (!rects) {
    return null
  }

  const placed: Record<string, PlacedTile> = {}
  order.forEach((id, index) => {
    placed[id] = { ...rects[id], z: index + 1 }
  })
  return placed
}

// Where each stream goes, or null for the CSS grid (the grid preset, before the
// wall is measured, or a hand-made layout with no room for a new stream).
export function resolveLayout(
  layout: StreamLayout,
  ids: string[],
  size: WallSize | null,
  options: ResolveOptions
): Record<string, PlacedTile> | null {
  if (layout.mode === "grid" || ids.length === 0 || !size || size.width <= 0 || size.height <= 0) {
    return null
  }

  if (layout.mode === "custom") {
    return custom(layout, ids, size, options.headerHeight)
  }

  const primaryId = primaryOf(ids, layout.primaryId)
  return layout.mode === "theater"
    ? theater(ids, primaryId, size, options)
    : pictureInPicture(ids, primaryId, size, options)
}

// Drops removed streams from a hand-made layout, so one that comes back later
// gets a fresh free spot instead of a stale rect that may now be taken.
export function pruneLayout(layout: StreamLayout, ids: string[]): StreamLayout {
  if (layout.mode !== "custom") {
    return layout
  }

  const present = new Set(ids)
  const isStale = (id: string) => !present.has(id)
  if (!layout.order.some(isStale) && !Object.keys(layout.rects).some(isStale)) {
    return layout
  }

  const rects: Record<string, TileRect> = {}
  for (const id of ids) {
    if (layout.rects[id]) {
      rects[id] = layout.rects[id]
    }
  }
  return { mode: "custom", rects, order: layout.order.filter((id) => present.has(id)) }
}

// The preset a layout came from, or null once tiles were moved by hand.
export function layoutPreset(layout: StreamLayout): LayoutPreset | null {
  return layout.mode === "custom" ? null : layout.mode
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

// A tile moved by a pointer offset (fractions of the wall), kept on the wall.
export function moveRect(start: TileRect, dx: number, dy: number): TileRect {
  return {
    ...start,
    x: clamp(start.x + dx, 0, 1 - start.w),
    y: clamp(start.y + dy, 0, 1 - start.h),
  }
}

// A tile resized from its bottom-right corner, kept on the wall and no smaller
// than the minimum tile size.
export function resizeRect(start: TileRect, dw: number, dh: number, size: WallSize): TileRect {
  const minW = Math.min(MIN_TILE_WIDTH / size.width, 1 - start.x)
  const minH = Math.min(MIN_TILE_HEIGHT / size.height, 1 - start.y)
  return {
    ...start,
    w: clamp(start.w + dw, minW, 1 - start.x),
    h: clamp(start.h + dh, minH, 1 - start.y),
  }
}

// Turns measured tile boxes (pixels, relative to the wall) into rects. A grid
// that scrolled past the wall is scaled down to fit it, keeping its shape.
export function rectsFromBoxes(
  boxes: Record<string, { left: number; top: number; width: number; height: number }>,
  size: WallSize
): Record<string, TileRect> {
  const entries = Object.entries(boxes)
  const right = Math.max(size.width, ...entries.map(([, box]) => box.left + box.width))
  const bottom = Math.max(size.height, ...entries.map(([, box]) => box.top + box.height))
  const rects: Record<string, TileRect> = {}

  for (const [id, box] of entries) {
    rects[id] = {
      x: clamp(box.left / right, 0, 1),
      y: clamp(box.top / bottom, 0, 1),
      w: clamp(box.width / right, 0, 1),
      h: clamp(box.height / bottom, 0, 1),
    }
  }
  return rects
}
