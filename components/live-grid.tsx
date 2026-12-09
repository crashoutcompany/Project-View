"use client";

import * as React from "react";
import { PanelLeftOpen, RadioTower } from "lucide-react";

import { LiveTile, TILE_HEADER_HEIGHT } from "@/components/live-tile";
import { fullscreenSaverAction } from "@/lib/fullscreen-saver";
import { packGrid, type GridPack } from "@/lib/grid-pack";
import { useTileArrangement } from "@/components/use-tile-arrangement";
import {
  GRID_LAYOUT,
  resolveLayout,
  type PlacedTile,
  type StreamLayout,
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

type TilePlacementInput = {
  index: number;
  count: number;
  layout: GridLayout;
  // Set in positioned layouts.
  tile: PlacedTile | undefined;
  positioned: boolean;
  spotlit: boolean;
  interacting: boolean;
};

// One big plus small: the first stream spans the left column and the rest
// stack on the right. Placement is by CSS, not DOM order, so no iframe
// remounts. The spotlit tile covers the screen in place rather than moving in
// the DOM, so no player reloads when the spotlight switches. Positioned
// layouts move tiles with left/top/width/height only.
function tilePlacement({
  index,
  count,
  layout,
  tile,
  positioned,
  spotlit,
  interacting,
}: TilePlacementInput): { className?: string; style?: React.CSSProperties } {
  if (spotlit) {
    return {
      className: "fixed inset-0 z-10",
      // Above the other positioned tiles, which carry their own z-index.
      style: positioned ? { zIndex: count + 1 } : undefined,
    };
  }

  if (tile) {
    return {
      className: cn(
        "absolute",
        !interacting &&
          "transition-[left,top,width,height] duration-200 ease-out motion-reduce:transition-none",
      ),
      style: tileStyle(tile),
    };
  }

  if (positioned || layout !== "featured" || count <= 1) {
    return {};
  }

  return index === 0
    ? {
        className:
          "md:col-start-1 md:row-start-1 md:[grid-row-end:span_var(--featured-span)]",
        style: { "--featured-span": Math.max(count - 1, 1) } as React.CSSProperties,
      }
    : { className: "md:col-start-2" };
}

function EmptyWall() {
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

type WallPropsInput = {
  // Tiles are absolutely positioned rather than placed by the CSS grid.
  placed: boolean;
  pack: GridPack | null;
  interacting: boolean;
  count: number;
  layout: GridLayout;
};

function wallProps({
  placed,
  pack,
  interacting,
  count,
  layout,
}: WallPropsInput): {
  className: string;
  style?: React.CSSProperties;
} {
  if (placed) {
    // Its own stacking context, so tile z-indexes stay below the fullscreen
    // switcher. Not a transform: the spotlit tile is fixed.
    return {
      className: cn("relative isolate h-full overflow-hidden", interacting && "select-none"),
    };
  }

  if (pack) {
    return {
      // Safe, so rows that overflow scroll from the top.
      className: "grid h-full gap-px [place-content:safe_center]",
      style: {
        gridTemplateColumns: `repeat(${pack.columns}, ${pack.tileWidth}px)`,
        gridAutoRows: `${pack.tileHeight}px`,
      },
    };
  }

  return {
    className: cn("grid h-full gap-px auto-rows-fr bg-border/20", getGridClass(count, layout)),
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
  const channelIds = channels.map((channel) => channel.channelId);
  const placed = resolveLayout(arrangement, channelIds, size, {
    headerHeight: TILE_HEADER_HEIGHT,
    gap: GRID_GAP,
  });
  // Never while a stream is spotlit: it covers the wall.
  const arrangeable =
    Boolean(onArrangementChange) && channels.length > 0 && spotlightChannelId === null;

  const interacting = useTileArrangement({
    wall: gridElement,
    size,
    placed,
    channelIds,
    enabled: arrangeable,
    onArrangementChange,
  });

  if (channels.length === 0) {
    return <EmptyWall />;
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
      {...wallProps({
        placed: placed !== null,
        pack,
        interacting: interacting !== null,
        count: channels.length,
        layout,
      })}
    >
      {channels.map((channel, index) => {
        const spotlit = spotlightChannelId === channel.channelId;
        const { className, style } = tilePlacement({
          index,
          count: channels.length,
          layout,
          tile: placed?.[channel.channelId],
          positioned: placed !== null,
          spotlit,
          interacting: interacting !== null,
        });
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
            // A ring only helps tell streams apart when there is more than
            // one, and not while a single stream fills the screen.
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
            className={className}
            style={style}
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
