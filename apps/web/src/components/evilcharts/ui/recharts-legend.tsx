import { getPayloadConfigFromPayload, useChart } from "@/components/evilcharts/ui/recharts-chart";
import * as RechartsPrimitive from "recharts";
import { cn } from "@/lib/utils";
import * as React from "react";

type ChartLegendVariant =
  | "square"
  | "circle"
  | "circle-outline"
  | "rounded-square"
  | "rounded-square-outline"
  | "vertical-bar"
  | "horizontal-bar";

function ChartLegendContent({
  className,
  hideIcon = false,
  nameKey,
  payload,
  verticalAlign,
  align = "right",
  selected,
  onSelectChange,
  isClickable,
  variant = "rounded-square",
}: React.ComponentProps<"div"> & {
  hideIcon?: boolean;
  nameKey?: string;
  selected?: string | null;
  isClickable?: boolean;
  onSelectChange?: (selected: string | null) => void;
  variant?: ChartLegendVariant;
} & RechartsPrimitive.DefaultLegendContentProps) {
  const { config } = useChart();

  if (!payload?.length) {
    return null;
  }

  return (
    <div
      className={cn(
        "flex items-center gap-[16px] select-none",
        align === "left" && "justify-start",
        align === "center" && "justify-center",
        align === "right" && "justify-end",
        verticalAlign === "top" ? "pb-[16px]" : "pt-[16px]",
        className,
      )}
    >
      {payload
        .filter((item) => item.type !== "none")
        .map((item) => {
          // For pie charts, item.value contains the sector name (e.g., "chrome")
          // For radial charts, the name is in item.payload[nameKey]
          // For other charts, item.dataKey contains the series name (e.g., "desktop")
          const payloadName =
            nameKey && item.payload
              ? (item.payload as Record<string, unknown>)[nameKey]
              : undefined;
          const key = `${payloadName ?? item.value ?? item.dataKey ?? "value"}`;
          const itemConfig = getPayloadConfigFromPayload(config, item, key);
          const isSelected = selected === null || selected === key;



          return (
            <div
              key={key}
              className={cn(
                "[&>svg]:text-muted-foreground flex items-center gap-[6px] transition-opacity [&>svg]:h-[12px] [&>svg]:w-[12px]",
                !isSelected && "font-medium",
                isClickable && "cursor-pointer",
              )}
              role={isClickable ? 'button' : undefined}
              tabIndex={isClickable ? 0 : undefined}
              aria-pressed={isClickable ? selected === key : undefined}
              onKeyDown={event => {
                if (isClickable && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault(); onSelectChange?.(selected === key ? null : key);
                }
              }}
              onClick={() => {
                if (!isClickable) return;

                onSelectChange?.(selected === key ? null : key);
              }}
            >
              {itemConfig?.icon && !hideIcon ? (
                <itemConfig.icon />
              ) : (
                <LegendIndicator
                  variant={variant}
                  dataKey={key}
                />
              )}
              {itemConfig?.label}
            </div>
          );
        })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Legend indicator — each variant gets its own branch so future variants
// can diverge freely in markup & style.
// ---------------------------------------------------------------------------

function LegendIndicator({
  variant,
  dataKey,
}: {
  variant: ChartLegendVariant;
  dataKey: string;
}) {
  const fillStyle = getLegendFillStyle(dataKey);
  const outlineStyle = getLegendOutlineStyle(dataKey);

  switch (variant) {
    case "square":
      return <div className="h-[8px] w-[8px] shrink-0" style={fillStyle} />;

    case "circle":
      return <div className="h-[8px] w-[8px] shrink-0 rounded-full" style={fillStyle} />;

    case "circle-outline":
      return (
        <div
          className="h-[10px] w-[10px] shrink-0 rounded-full p-[1.5px]"
          style={outlineStyle}
        />
      );

    case "vertical-bar":
      return <div className="h-[12px] w-[4px] shrink-0 rounded-pills" style={fillStyle} />;

    case "horizontal-bar":
      return <div className="h-[4px] w-[12px] shrink-0 rounded-pills" style={fillStyle} />;

    case "rounded-square-outline":
      return (
        <div
          className="h-[10px] w-[10px] shrink-0 rounded-pills p-[1.5px]"
          style={outlineStyle}
        />
      );

    case "rounded-square":
    default:
      return <div className="h-[8px] w-[8px] shrink-0 rounded-pills" style={fillStyle} />;
  }
}

// ---------------------------------------------------------------------------
// Style helpers
// ---------------------------------------------------------------------------

function getLegendFillStyle(dataKey: string): React.CSSProperties {
  return { backgroundColor: `var(--color-${dataKey}-0)`, border: '0' };
}
function getLegendOutlineStyle(dataKey: string): React.CSSProperties {
  return { border: `1px solid var(--color-${dataKey}-0)` };
}

const ChartLegend = RechartsPrimitive.Legend;

export { ChartLegend, ChartLegendContent, type ChartLegendVariant };
