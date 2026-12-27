// Adapted from EvilCharts registry recharts-bar-chart; see ../PROVENANCE.md.
// Trace Harbor edition: static, solid fills, honest loading; no alternate animation engine.
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { BarChart as RechartsBarChart, Bar as RechartsBar, XAxis as RechartsXAxis, YAxis as RechartsYAxis, CartesianGrid } from 'recharts'
import { ChartContainer, type ChartConfig } from '../ui/recharts-chart'
import { ChartTooltip, ChartTooltipContent, type TooltipVariant, type TooltipRoundness } from '../ui/recharts-tooltip'
import { ChartLegend, ChartLegendContent, type ChartLegendVariant } from '../ui/recharts-legend'
const BarChartContext = createContext<{ config: ChartConfig; isLoading: boolean; isExpanded: boolean; isHorizontal: boolean; selectedDataKey: string | null; selectDataKey: (key: string | null) => void } | null>(null)
function useBarChart() {
  const context = useContext(BarChartContext)
  if (!context) throw new Error('Use chart parts inside EvilBarChart')
  return context
}
export function EvilBarChart({ data, config, children, className, isLoading = false }: {
  data: Record<string, unknown>[]; config: ChartConfig; children: ReactNode; className?: string; isLoading?: boolean
}) {
  const [selectedDataKey, selectDataKey] = useState<string | null>(null)
  return <BarChartContext value={{ config, isLoading, isExpanded: false, isHorizontal: false, selectedDataKey, selectDataKey }}>
    {isLoading ? <p role="status">Loading chart…</p> : data.length === 0 ? <p>No chart data available.</p> :
      <ChartContainer config={config} className={className}>
        <RechartsBarChart accessibilityLayer data={data}>{children}</RechartsBarChart>
      </ChartContainer>}
  </BarChartContext>
}
function Bar({ dataKey }: { dataKey: string }) {
  const { selectedDataKey } = useBarChart()
  return <RechartsBar dataKey={dataKey} fill={`var(--color-${dataKey}-0)`} stroke="#000000"
    opacity={selectedDataKey && selectedDataKey !== dataKey ? 0.3 : 1} isAnimationActive={false} radius={16} />
}
type XAxisProps = ComponentProps<typeof RechartsXAxis>;

/**
 * The category axis. Ships with the chart's flat default styling and forwards
 * every Recharts XAxis prop, so `dataKey`, `tickFormatter`, etc. are passed
 * straight through. Hidden automatically while the chart is loading. Resolves
 * its axis type from the chart layout — categorical when vertical, numeric
 * when the bars run horizontally.
 */
function XAxis({
  tickLine = false,
  axisLine = false,
  tickMargin = 8,
  minTickGap = 8,
  type,
  ...props
}: XAxisProps) {
  const { isLoading, isHorizontal } = useBarChart();

  if (isLoading) return null;

  return (
    <RechartsXAxis
      tickLine={tickLine}
      axisLine={axisLine}
      tickMargin={tickMargin}
      minTickGap={minTickGap}
      type={type ?? (isHorizontal ? "number" : "category")}
      {...props}
    />
  );
}

type YAxisProps = ComponentProps<typeof RechartsYAxis>;

/**
 * The value axis. Forwards every Recharts YAxis prop and resolves its axis type
 * from the chart layout — numeric when vertical, categorical when the bars run
 * horizontally. Hidden automatically while the chart is loading.
 */
function YAxis({
  tickLine = false,
  axisLine = false,
  tickMargin = 8,
  minTickGap = 8,
  width = "auto",
  type,
  ...props
}: YAxisProps) {
  const { isLoading, isHorizontal } = useBarChart();

  if (isLoading) return null;

  return (
    <RechartsYAxis
      tickLine={tickLine}
      axisLine={axisLine}
      tickMargin={tickMargin}
      minTickGap={minTickGap}
      width={width}
      type={type ?? (isHorizontal ? "category" : "number")}
      {...props}
    />
  );
}

type GridProps = ComponentProps<typeof CartesianGrid>;

/**
 * The background grid lines. Defaults to dashed lines aligned to the value
 * axis based on the chart layout, and forwards every Recharts CartesianGrid
 * prop for full control.
 */
function Grid({ strokeDasharray = "3 3", vertical, horizontal, ...props }: GridProps) {
  const { isHorizontal } = useBarChart();

  return (
    <CartesianGrid
      strokeDasharray={strokeDasharray}
      vertical={vertical ?? isHorizontal}
      horizontal={horizontal ?? !isHorizontal}
      {...props}
    />
  );
}

type TooltipProps = {
  variant?: TooltipVariant; // visual style of the tooltip surface
  roundness?: TooltipRoundness; // border-radius of the tooltip
  defaultIndex?: number; // data index shown by default with no hover
};

/**
 * The hover tooltip. Reads the chart's selection from context so its content
 * dims unselected series. Hidden automatically while the chart is loading.
 */
function Tooltip({ variant, roundness, defaultIndex }: TooltipProps) {
  const { isLoading, selectedDataKey } = useBarChart();

  if (isLoading) return null;

  return (
    <ChartTooltip
      cursor={false}
      defaultIndex={defaultIndex}
      content={
        <ChartTooltipContent selected={selectedDataKey} roundness={roundness} variant={variant} />
      }
    />
  );
}

type LegendProps = {
  variant?: ChartLegendVariant; // visual style of the legend indicators
  align?: "left" | "center" | "right"; // horizontal placement
  verticalAlign?: "top" | "middle" | "bottom"; // vertical placement
  isClickable?: boolean; // lets each entry toggle selection of its series
};

/**
 * The series legend. When `isClickable` is set, each entry toggles selection of
 * its series, driving the shared selection state read by every <Bar />.
 */
function Legend({
  variant,
  align = "right",
  verticalAlign = "top",
  isClickable = false,
}: LegendProps) {
  const { selectedDataKey, selectDataKey } = useBarChart();

  return (
    <ChartLegend
      verticalAlign={verticalAlign}
      align={align}
      content={
        <ChartLegendContent
          selected={selectedDataKey}
          onSelectChange={selectDataKey}
          isClickable={isClickable}
          variant={variant}
        />
      }
    />
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Custom bar shape
// ─────────────────────────────────────────────────────────────────────────────

// Raw geometry Recharts hands to a custom bar shape

EvilBarChart.Bar = Bar
EvilBarChart.XAxis = XAxis
EvilBarChart.YAxis = YAxis
EvilBarChart.Grid = Grid
EvilBarChart.Tooltip = Tooltip
EvilBarChart.Legend = Legend
