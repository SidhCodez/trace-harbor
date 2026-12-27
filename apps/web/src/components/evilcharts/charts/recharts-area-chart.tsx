// Adapted from EvilCharts registry recharts-area-chart; see ../PROVENANCE.md.
// Trace Harbor edition: static, solid fills, honest loading; no alternate animation engine.
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react'
import { AreaChart as RechartsAreaChart, Area as RechartsArea, XAxis as RechartsXAxis, YAxis as RechartsYAxis, CartesianGrid } from 'recharts'
import { ChartContainer, axisValueToPercentFormatter, type ChartConfig } from '../ui/recharts-chart'
import { ChartTooltip, ChartTooltipContent, type TooltipVariant, type TooltipRoundness } from '../ui/recharts-tooltip'
import { ChartLegend, ChartLegendContent, type ChartLegendVariant } from '../ui/recharts-legend'
const STROKE_WIDTH = 1
const AreaChartContext = createContext<{ config: ChartConfig; isLoading: boolean; isExpanded: boolean; isHorizontal: boolean; selectedDataKey: string | null; selectDataKey: (key: string | null) => void } | null>(null)
function useAreaChart() {
  const context = useContext(AreaChartContext)
  if (!context) throw new Error('Use chart parts inside EvilAreaChart')
  return context
}
export function EvilAreaChart({ data, config, children, className, isLoading = false }: {
  data: Record<string, unknown>[]; config: ChartConfig; children: ReactNode; className?: string; isLoading?: boolean
}) {
  const [selectedDataKey, selectDataKey] = useState<string | null>(null)
  return <AreaChartContext value={{ config, isLoading, isExpanded: false, isHorizontal: false, selectedDataKey, selectDataKey }}>
    {isLoading ? <p role="status">Loading chart…</p> : data.length === 0 ? <p>No chart data available.</p> :
      <ChartContainer config={config} className={className}>
        <RechartsAreaChart accessibilityLayer data={data}>{children}</RechartsAreaChart>
      </ChartContainer>}
  </AreaChartContext>
}
function Area({ dataKey }: { dataKey: string }) {
  const { selectedDataKey } = useAreaChart()
  return <RechartsArea dataKey={dataKey} fill={`var(--color-${dataKey}-0)`} stroke="#000000"
    opacity={selectedDataKey && selectedDataKey !== dataKey ? 0.3 : 1} isAnimationActive={false} dot={false} type="linear" />
}
type XAxisProps = ComponentProps<typeof RechartsXAxis>;

/**
 * The horizontal category axis. Ships with the chart's flat default styling and
 * forwards every Recharts XAxis prop, so `dataKey`, `tickFormatter`, etc. are
 * passed straight through. Hidden automatically while the chart is loading.
 */
function XAxis({
  tickLine = false,
  axisLine = false,
  tickMargin = 8,
  minTickGap = 8,
  ...props
}: XAxisProps) {
  const { isLoading } = useAreaChart();

  if (isLoading) return null;

  return (
    <RechartsXAxis
      tickLine={tickLine}
      axisLine={axisLine}
      tickMargin={tickMargin}
      minTickGap={minTickGap}
      {...props}
    />
  );
}

type YAxisProps = ComponentProps<typeof RechartsYAxis>;

/**
 * The vertical value axis. Forwards every Recharts YAxis prop and, when the
 * chart uses an expanded stack, formats ticks as percentages automatically.
 * Hidden automatically while the chart is loading.
 */
function YAxis({
  tickLine = false,
  axisLine = false,
  tickMargin = 8,
  minTickGap = 8,
  width = "auto",
  tickFormatter,
  ...props
}: YAxisProps) {
  const { isLoading, isExpanded } = useAreaChart();

  if (isLoading) return null;

  return (
    <RechartsYAxis
      tickLine={tickLine}
      axisLine={axisLine}
      tickMargin={tickMargin}
      minTickGap={minTickGap}
      width={width}
      tickFormatter={isExpanded ? axisValueToPercentFormatter : tickFormatter}
      {...props}
    />
  );
}

type GridProps = ComponentProps<typeof CartesianGrid>;

/**
 * The background grid lines. Defaults to horizontal-only dashed lines and
 * forwards every Recharts CartesianGrid prop for full control.
 */
function Grid({ vertical = false, strokeDasharray = "3 3", ...props }: GridProps) {
  return <CartesianGrid vertical={vertical} strokeDasharray={strokeDasharray} {...props} />;
}

type TooltipProps = {
  variant?: TooltipVariant; // visual style of the tooltip surface
  roundness?: TooltipRoundness; // border-radius of the tooltip
  defaultIndex?: number; // data index shown by default with no hover
  cursor?: boolean; // whether the vertical cursor line follows the pointer
};

/**
 * The hover tooltip. Reads the chart's selection from context so its content
 * dims unselected series. Hidden automatically while the chart is loading.
 */
function Tooltip({ variant, roundness, defaultIndex, cursor = true }: TooltipProps) {
  const { isLoading, selectedDataKey } = useAreaChart();

  if (isLoading) return null;

  return (
    <ChartTooltip
      defaultIndex={defaultIndex}
      cursor={cursor ? { strokeDasharray: "3 3", strokeWidth: STROKE_WIDTH } : false}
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
 * its series, driving the shared selection state read by every <Area />.
 */
function Legend({
  variant,
  align = "right",
  verticalAlign = "top",
  isClickable = false,
}: LegendProps) {
  const { selectedDataKey, selectDataKey } = useAreaChart();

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

EvilAreaChart.Area = Area
EvilAreaChart.XAxis = XAxis
EvilAreaChart.YAxis = YAxis
EvilAreaChart.Grid = Grid
EvilAreaChart.Tooltip = Tooltip
EvilAreaChart.Legend = Legend
