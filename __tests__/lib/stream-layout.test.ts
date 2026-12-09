import { describe, expect, it } from "vitest"

import {
  findFreeSpot,
  GRID_LAYOUT,
  layoutPreset,
  moveRect,
  overlaps,
  pruneLayout,
  rectsFromBoxes,
  resizeRect,
  resolveLayout,
  type PlacedTile,
  type StreamLayout,
  type TileRect,
} from "@/lib/stream-layout"

const SIZE = { width: 1600, height: 900 }
const OPTIONS = { headerHeight: 32, gap: 1 }

function ids(count: number) {
  return Array.from({ length: count }, (_, index) => `c${index + 1}`)
}

function onWall(rect: TileRect) {
  const epsilon = 1e-9
  return (
    rect.x >= -epsilon &&
    rect.y >= -epsilon &&
    rect.x + rect.w <= 1 + epsilon &&
    rect.y + rect.h <= 1 + epsilon &&
    rect.w > 0 &&
    rect.h > 0
  )
}

function pairs(placed: Record<string, PlacedTile>) {
  const list = Object.entries(placed)
  return list.flatMap(([a, ra], index) => list.slice(index + 1).map(([b, rb]) => [a, ra, b, rb] as const))
}

describe("resolveLayout", () => {
  it("leaves the grid to CSS, and waits for the wall to be measured", () => {
    expect(resolveLayout(GRID_LAYOUT, ids(3), SIZE, OPTIONS)).toBeNull()
    expect(resolveLayout({ mode: "theater", primaryId: null }, ids(3), null, OPTIONS)).toBeNull()
    expect(resolveLayout({ mode: "pip", primaryId: null }, [], SIZE, OPTIONS)).toBeNull()
  })

  it.each([1, 2, 3, 4, 5, 6])("theater places %i streams on the wall without overlap", (count) => {
    const placed = resolveLayout({ mode: "theater", primaryId: null }, ids(count), SIZE, OPTIONS)!

    expect(Object.keys(placed)).toEqual(ids(count))
    Object.values(placed).forEach((rect) => expect(onWall(rect)).toBe(true))
    pairs(placed).forEach(([, a, , b]) => expect(overlaps(a, b)).toBe(false))
    // The big tile is bigger than every tile in the strip.
    Object.entries(placed)
      .filter(([id]) => id !== "c1")
      .forEach(([, rect]) => expect(rect.w * rect.h).toBeLessThan(placed.c1.w * placed.c1.h))
  })

  it.each([1, 2, 3, 4, 5, 6])("picture-in-picture floats %i streams over the main one only", (count) => {
    const placed = resolveLayout({ mode: "pip", primaryId: "c2" }, ids(count), SIZE, OPTIONS)!
    const primary = count >= 2 ? "c2" : "c1"

    expect(placed[primary]).toEqual({ x: 0, y: 0, w: 1, h: 1, z: 1 })
    Object.values(placed).forEach((rect) => expect(onWall(rect)).toBe(true))
    pairs(placed)
      .filter(([a, , b]) => a !== primary && b !== primary)
      .forEach(([, a, , b]) => expect(overlaps(a, b)).toBe(false))
    Object.entries(placed)
      .filter(([id]) => id !== primary)
      .forEach(([, rect]) => expect(rect.z).toBeGreaterThan(placed[primary].z))
  })

  it("falls back to the first stream when the primary one was removed", () => {
    const placed = resolveLayout({ mode: "pip", primaryId: "gone" }, ids(2), SIZE, OPTIONS)!
    expect(placed.c1.w).toBe(1)
  })

  it("keeps hand-placed tiles and puts a new stream in free space", () => {
    const layout: StreamLayout = {
      mode: "custom",
      rects: { c1: { x: 0, y: 0, w: 0.5, h: 0.5 }, c2: { x: 0.5, y: 0, w: 0.5, h: 0.5 } },
      order: ["c2", "c1"],
    }
    const placed = resolveLayout(layout, ids(3), SIZE, OPTIONS)!

    expect(placed.c1).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5, z: 2 })
    expect(placed.c2.z).toBe(1)
    expect(placed.c3.z).toBe(3)
    expect(onWall(placed.c3)).toBe(true)
    pairs(placed).forEach(([, a, , b]) => expect(overlaps(a, b)).toBe(false))
  })

  it("adds streams one by one up to six without overlap", () => {
    let layout: StreamLayout = { mode: "custom", rects: { c1: { x: 0.2, y: 0.1, w: 0.4, h: 0.4 } }, order: ["c1"] }
    for (let count = 2; count <= 6; count += 1) {
      const placed: Record<string, PlacedTile> = resolveLayout(layout, ids(count), SIZE, OPTIONS)!
      pairs(placed).forEach(([, a, , b]) => expect(overlaps(a, b)).toBe(false))
      layout = { mode: "custom", rects: placed, order: ids(count) }
    }
  })

  it("shrinks hand-placed tiles to make room for a new stream, keeping their arrangement", () => {
    const layout: StreamLayout = {
      mode: "custom",
      rects: { c1: { x: 0, y: 0, w: 0.5, h: 1 }, c2: { x: 0.5, y: 0, w: 0.5, h: 1 } },
      order: ["c1", "c2"],
    }
    const placed = resolveLayout(layout, ids(6), SIZE, OPTIONS)!

    expect(Object.keys(placed)).toHaveLength(6)
    expect(placed.c1.x).toBe(0)
    expect(placed.c2.x).toBeCloseTo(placed.c1.w)
    expect(placed.c1.w).toBeLessThan(0.5)
    Object.values(placed).forEach((rect) => expect(onWall(rect)).toBe(true))
    pairs(placed).forEach(([, a, , b]) => expect(overlaps(a, b)).toBe(false))
  })

  it("falls back to the grid instead of overlapping when nothing makes room", () => {
    const layout: StreamLayout = {
      mode: "custom",
      rects: { c1: { x: 0, y: 0, w: 1, h: 1 } },
      order: ["c1"],
    }
    const tiny = { width: 300, height: 200 }
    expect(resolveLayout(layout, ids(20), tiny, OPTIONS)).toBeNull()
  })
})

describe("pruneLayout", () => {
  it("drops removed streams from a custom layout and keeps the rest as is", () => {
    const layout: StreamLayout = {
      mode: "custom",
      rects: { a: { x: 0, y: 0, w: 0.5, h: 0.5 }, b: { x: 0.5, y: 0, w: 0.5, h: 0.5 } },
      order: ["a", "b"],
    }
    expect(pruneLayout(layout, ["a", "b", "c"])).toBe(layout)
    expect(pruneLayout(layout, ["b"])).toEqual({
      mode: "custom",
      rects: { b: { x: 0.5, y: 0, w: 0.5, h: 0.5 } },
      order: ["b"],
    })
    const preset: StreamLayout = { mode: "theater", primaryId: "a" }
    expect(pruneLayout(preset, [])).toBe(preset)
  })
})

describe("layoutPreset", () => {
  it("names the preset, or null for a hand-made layout", () => {
    expect(layoutPreset(GRID_LAYOUT)).toBe("grid")
    expect(layoutPreset({ mode: "pip", primaryId: null })).toBe("pip")
    expect(layoutPreset({ mode: "custom", rects: {}, order: [] })).toBeNull()
  })
})

describe("moveRect and resizeRect", () => {
  const start = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }

  it("moves a tile but keeps it on the wall", () => {
    expect(moveRect(start, 0.1, -0.1)).toEqual({ x: 0.35, y: 0.15, w: 0.5, h: 0.5 })
    expect(moveRect(start, 1, 1)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 })
    expect(moveRect(start, -1, -1)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 })
  })

  it("resizes from the corner within the wall and above the minimum size", () => {
    expect(resizeRect(start, 1, 1, SIZE)).toEqual({ x: 0.25, y: 0.25, w: 0.75, h: 0.75 })
    const small = resizeRect(start, -1, -1, SIZE)
    expect(small.w * SIZE.width).toBeCloseTo(160)
    expect(small.h * SIZE.height).toBeCloseTo(120)
  })
})

describe("findFreeSpot", () => {
  it("finds the first open spot and gives up when the wall is full", () => {
    const spot = findFreeSpot([{ x: 0, y: 0, w: 0.5, h: 1 }], SIZE, 32)!
    expect(spot.x).toBeGreaterThanOrEqual(0.5)
    expect(findFreeSpot([{ x: 0, y: 0, w: 1, h: 1 }], SIZE, 32)).toBeNull()
  })
})

describe("rectsFromBoxes", () => {
  it("scales a grid that ran past the wall back onto it", () => {
    const rects = rectsFromBoxes(
      {
        a: { left: 0, top: 0, width: 800, height: 900 },
        b: { left: 0, top: 900, width: 800, height: 900 },
      },
      SIZE
    )
    expect(rects.a).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 })
    expect(rects.b).toEqual({ x: 0, y: 0.5, w: 0.5, h: 0.5 })
  })
})
