"use client"

import * as React from "react"
import { GalleryHorizontalEnd, LayoutGrid, PictureInPicture2 } from "lucide-react"

import type { LayoutPreset } from "@/lib/stream-layout"
import { cn } from "@/lib/utils"

const PRESETS: { value: LayoutPreset; label: string; Icon: typeof LayoutGrid }[] = [
  { value: "grid", label: "Grid", Icon: LayoutGrid },
  { value: "theater", label: "Theater", Icon: GalleryHorizontalEnd },
  { value: "pip", label: "Picture in picture", Icon: PictureInPicture2 },
]

type LayoutSwitcherProps = {
  // The preset in use, or null once tiles were moved by hand.
  value: LayoutPreset | null
  onChange: (preset: LayoutPreset) => void
  disabled?: boolean
}

// Desktop only: the wall's arrangement. Picking a preset again resets any
// tiles moved by hand.
export function LayoutSwitcher({ value, onChange, disabled = false }: LayoutSwitcherProps) {
  return (
    <div
      role="group"
      aria-label="Stream layout"
      title={value === null ? "Custom layout: pick a preset to rearrange" : undefined}
      className="flex h-7 items-stretch gap-0.5 rounded-md border border-border/60 p-0.5"
    >
      {PRESETS.map(({ value: preset, label, Icon }) => (
        <button
          key={preset}
          type="button"
          aria-pressed={value === preset}
          aria-label={`${label} layout`}
          title={`${label} layout`}
          disabled={disabled}
          onClick={() => onChange(preset)}
          className={cn(
            "flex w-7 items-center justify-center rounded-sm text-muted-foreground transition-[background-color,color,scale] duration-[120ms] ease-out hover:text-foreground active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
            value === preset && "bg-muted text-foreground"
          )}
        >
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  )
}
