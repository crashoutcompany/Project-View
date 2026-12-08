"use client";

import * as React from "react";
import { PanelLeftOpen, RadioTower } from "lucide-react";

import { LiveTile, TILE_HEADER_HEIGHT } from "@/components/live-tile";
import { fullscreenSaverAction } from "@/lib/fullscreen-saver";
import { packGrid } from "@/lib/grid-pack";
import {
  GRID_LAYOUT,
  moveRect,
  rectsFromBoxes,
  resizeRect,
  resolveLayout,
  type PlacedTile,
  type StreamLayout,
  type TileRect,
} from "@/lib/stream-layout";
import type {
  GridLayout,
  Settings,
  StreamFit,
  StreamQuality,
} from "@/lib/settings";
import { ChannelResult } from "@/lib/types";
import { cn } from "@/lib/utils";

type LiveGridProps = {
  channels: ChannelResult[];
  activeAudioChannelId: string | null;
  twitchParents: string[];
  layout?: GridLayout;
  quality?: StreamQuality;
  fit?: StreamFit;
  audioSyncKey?: string;
  onFocusAudio?: (channelId: string) => void;
  // The stream whose player is fullscreen, if it is one of these.
  fullscreenChannelId?: string | null;
  // The stream the keyboard shortcuts act on.
  focusedChannelId?: string | null;
  // The stream shown alone over the fullscreen wall.
  spotlightChannelId?: string | null;
  saverSettings?: Pick<Settings, "saveResourcesOnFullscreen" | "pauseOthersOnFullscreen">;
  // Desktop arrangement. The grid preset keeps the CSS grid above.
  arrangement?: StreamLayout;
  // Set on desktop: tiles can be dragged and resized, which turns the
  // arrangement into a custom one.
  onArrangementChange?: (layout: StreamLayout) => void;
};

const SAVER_OFF = { saveResourcesOnFullscreen: false, pauseOthersOnFullscreen: false };

// Matches the grid's gap-px.
const GRID_GAP = 1;

type Size = { width: number; height: number };

// The element's content size, or null before the first measure (and on the
// server), when the grid falls back to its CSS layout.
function useElementSize() {
  const [element, setElement] = React.useState<HTMLElement | null>(null);
  const [size, setSize] = React.useState<Size | null>(null);

  React.useEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((current) =>
        current?.width === width && current.height === height
          ? current
          : { width, height },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return [setElement, size, element] as const;
}

type Interaction = {
  kind: "drag" | "resize";
  channelId: string;
  start: TileRect;
  rects: Record<string, TileRect>;
  order: string[];
};

// Where every tile is on screen right now, as rects of the wall.
function measureTiles(grid: HTMLElement, size: Size) {
  const origin = grid.getBoundingClientRect();
  const boxes: Record<string, { left: number; top: number; width: number; height: number }> = {};
  grid.querySelectorAll<HTMLElement>("[data-tile]").forEach((tile) => {
    const box = tile.getBoundingClientRect();
    if (tile.dataset.channelId) {
      boxes[tile.dataset.channelId] = {
        left: box.left - origin.left,
        top: box.top - origin.top,
        width: box.width,
        height: box.height,
      };
    }
  });
  return rectsFromBoxes(boxes, size);
}

function percent(value: number) {
  return `${value * 100}%`;
}

function tileStyle(tile: PlacedTile): React.CSSProperties {
  return {
    left: percent(tile.x),
    top: percent(tile.y),
    width: percent(tile.w),
    height: percent(tile.h),
    zIndex: tile.z,
  };
}

function getGridClass(count: number, layout: GridLayout) {
  if (count <= 1) return "";
  // Fixed layouts scroll instead of squeezing every tile into the viewport.
  if (layout === "one-column") return "auto-rows-[minmax(min(60svh,24rem),1fr)]";
  if (layout === "two-columns") {
    return "auto-rows-[minmax(min(40svh,16rem),1fr)] sm:grid-cols-2";
  }
  if (layout === "featured") {
    return "auto-rows-[minmax(min(40svh,12rem),1fr)] md:grid-cols-[3fr_1fr] md:auto-rows-fr";
  }
  if (count === 2) return "md:grid-cols-2";
  if (count <= 4) return "md:grid-cols-2";
  if (count <= 6) return "md:grid-cols-2 xl:grid-cols-3";
  return "md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";
}

export function LiveGrid({
  channels,
  activeAudioChannelId,
  twitchParents,
  layout = "auto",
  quality,
  fit = "fit",
  audioSyncKey,
  onFocusAudio,
  fullscreenChannelId = null,
  focusedChannelId = null,
  spotlightChannelId = null,
  saverSettings = SAVER_OFF,
  arrangement = GRID_LAYOUT,
  onArrangementChange,
}: LiveGridProps) {
  const [setGridElement, size, gridElement] = useElementSize();
  const [interacting, setInteracting] = React.useState<Interaction["kind"] | null>(null);
  const interactionRef = React.useRef<Interaction | null>(null);
  const channelIds = channels.map((channel) => channel.channelId);
  const placed = resolveLayout(arrangement, channelIds, size, {
    headerHeight: TILE_HEADER_HEIGHT,
    gap: GRID_GAP,
  });
  // Never while a stream is spotlit: it covers the wall.
  const arrangeable =
    Boolean(onArrangementChange) && channels.length > 0 && spotlightChannelId === null;

  // Starting a drag from a preset (or the grid) freezes where every tile is
  // now into a custom layout, so nothing jumps; the moved tile goes on top.
  const startInteraction = React.useEffectEvent(
    (kind: Interaction["kind"], channelId: string) => {
      if (!gridElement || !size || !onArrangementChange) {
        return false;
      }

      const rects: Record<string, TileRect> = placed
        ? Object.fromEntries(
            Object.entries(placed).map(([id, { x, y, w, h }]) => [id, { x, y, w, h }]),
          )
        : measureTiles(gridElement, size);
      const back = placed
        ? Object.keys(placed).sort((a, b) => placed[a].z - placed[b].z)
        : channelIds;
      const start = rects[channelId];
      if (!start) {
        return false;
      }

      const order = [...back.filter((id) => id !== channelId), channelId];
      interactionRef.current = { kind, channelId, start, rects, order };
      setInteracting(kind);
      onArrangementChange({ mode: "custom", rects, order });
      return true;
    },
  );

  // Offsets are from where the pointer went down, so a tile clamped at the
  // wall's edge never drifts away from the pointer.
  const updateInteraction = React.useEffectEvent((dx: number, dy: number) => {
    const interaction = interactionRef.current;
    if (!interaction || !size || !onArrangementChange) {
      return;
    }

    const fx = dx / size.width;
    const fy = dy / size.height;
    const next =
      interaction.kind === "drag"
        ? moveRect(interaction.start, fx, fy)
        : resizeRect(interaction.start, fx, fy, size);
    interaction.rects = { ...interaction.rects, [interaction.channelId]: next };
    onArrangementChange({
      mode: "custom",
      rects: interaction.rects,
      order: interaction.order,
    });
  });

  const endInteraction = React.useEffectEvent(() => {
    interactionRef.current = null;
    setInteracting(null);
  });

  // interact.js attaches to the tiles already on the page rather than
  // wrapping them, so the players never remount. Loaded on demand: it touches
  // `window`, and phones never need it.
  React.useEffect(() => {
    if (!arrangeable || !gridElement) {
      return;
    }

    let cancelled = false;
    let unset: (() => void) | null = null;

    import("interactjs").then(({ default: interact }) => {
      if (cancelled) {
        return;
      }

      type Event = {
        target: Element;
        client: { x: number; y: number };
        clientX0: number;
        clientY0: number;
        interaction: { stop: () => void };
      };
      const start = (kind: Interaction["kind"]) => (event: Event) => {
        const channelId = (event.target as HTMLElement).dataset.channelId;
        if (!channelId || !startInteraction(kind, channelId)) {
          event.interaction.stop();
        }
      };
      const move = (event: Event) =>
        updateInteraction(event.client.x - event.clientX0, event.client.y - event.clientY0);

      const interactable = interact("[data-tile]", { context: gridElement })
        .styleCursor(false)
        .draggable({
          allowFrom: "[data-drag-handle]",
          ignoreFrom: "button, a, input",
          listeners: { start: start("drag"), move, end: endInteraction },
        })
        .resizable({
          edges: { right: "[data-resize-handle]", bottom: "[data-resize-handle]" },
          listeners: { start: start("resize"), move, end: endInteraction },
        });
      unset = () => interactable.unset();
    });

    return () => {
      cancelled = true;
      unset?.();
      // An unmount mid-drag must not leave the cover up.
      endInteraction();
    };
  }, [arrangeable, gridElement]);

  if (channels.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-center">
        <div className="space-y-4 text-muted-foreground">
          <RadioTower className="mx-auto size-8 opacity-30" />
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground/60">
              No streams yet
            </p>
            <p className="text-xs">
              Open the sidebar{" "}
              <PanelLeftOpen className="mb-0.5 inline size-3.5" /> and search
              for channels to watch.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Fit on the auto layout packs exact 16:9 players, so no tile letterboxes
  // and spare space gathers around the grid. Fixed layouts keep their rows.
  const pack =
    !placed && fit === "fit" && layout === "auto" && size
      ? packGrid({
          count: channels.length,
          width: size.width,
          height: size.height,
          headerHeight: TILE_HEADER_HEIGHT,
          gap: GRID_GAP,
        })
      : null;

  return (
    <div
      ref={setGridElement}
      data-layout={layout}
      data-arrangement={arrangement.mode}
      data-positioned={placed ? "" : undefined}
      data-packed={pack ? "" : undefined}
      className={cn(
        placed
          ? // Its own stacking context, so tile z-indexes stay below the
            // fullscreen switcher. Not a transform: the spotlit tile is fixed.
            cn("relative isolate h-full overflow-hidden", interacting && "select-none")
          : "grid h-full gap-px",
        placed
          ? null
          : pack
            ? // Safe, so rows that overflow scroll from the top.
              "[place-content:safe_center]"
            : cn("auto-rows-fr bg-border/20", getGridClass(channels.length, layout)),
      )}
      style={
        pack
          ? {
              gridTemplateColumns: `repeat(${pack.columns}, ${pack.tileWidth}px)`,
              gridAutoRows: `${pack.tileHeight}px`,
            }
          : undefined
      }
    >
      {channels.map((channel, index) => {
        const spotlit = spotlightChannelId === channel.channelId;
        const tile = placed?.[channel.channelId];
        const featured = !placed && layout === "featured" && channels.length > 1;
        return (
        <LiveTile
          key={channel.channelId}
          channel={channel}
          activeAudio={activeAudioChannelId === channel.channelId}
          twitchParents={twitchParents}
          quality={quality}
          fit={fit}
          audioSyncKey={audioSyncKey}
          onFocusAudio={onFocusAudio}
          // A ring only helps tell streams apart when there is more than one,
          // and not while a single stream fills the screen.
          focused={
            channels.length > 1 &&
            !spotlightChannelId &&
            focusedChannelId === channel.channelId
          }
          covered={spotlightChannelId !== null && !spotlit}
          arrangeable={arrangeable}
          saverAction={fullscreenSaverAction({
            channelId: channel.channelId,
            platform: channel.platform,
            fullscreenChannelId,
            settings: saverSettings,
          })}
          // One big plus small: the first stream spans the left column and
          // the rest stack on the right. Placement is by CSS, not DOM order,
          // so no iframe remounts.
          // The spotlit tile covers the screen in place rather than moving
          // in the DOM, so no player reloads when the spotlight switches.
          // Positioned layouts move tiles with left/top/width/height only.
          className={cn(
            featured
              ? index === 0
                ? "md:col-start-1 md:row-start-1 md:[grid-row-end:span_var(--featured-span)]"
                : "md:col-start-2"
              : undefined,
            tile &&
              !spotlit &&
              cn(
                "absolute",
                !interacting &&
                  "transition-[left,top,width,height] duration-200 ease-out motion-reduce:transition-none",
              ),
            spotlit && "fixed inset-0 z-10",
          )}
          style={
            spotlit && placed
              ? { zIndex: channels.length + 1 }
              : tile
                ? tileStyle(tile)
                : featured && index === 0
                  ? ({ "--featured-span": Math.max(channels.length - 1, 1) } as React.CSSProperties)
                  : undefined
          }
        />
        );
      })}
      {interacting ? (
        // Players are cross-origin iframes that swallow pointer events, so a
        // drag over one would stall. This sits over all of them until it ends.
        <div
          data-interaction-cover=""
          aria-hidden
          className={cn(
            "absolute inset-0 bg-transparent",
            interacting === "drag" ? "cursor-grabbing" : "cursor-se-resize",
          )}
          style={{ zIndex: channels.length + 2 }}
        />
      ) : null}
    </div>
  );
}
