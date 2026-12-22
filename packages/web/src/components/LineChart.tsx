import { Fragment, useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  lineChart,
  nearestSlot,
  stepSlot,
  type LineChartScale,
  type LineChartSeries,
  type LineChartSlot,
  type LineChartStyle,
  type ValueLabelMode,
} from '../game/line-chart';
import { pl } from '../i18n/pl';

export interface LineChartProps {
  label: string;
  slots: readonly LineChartSlot[];
  series: readonly LineChartSeries[];
  scale: LineChartScale;
  valueLabels: ValueLabelMode;
  separators: readonly number[];
  formatValue: (value: number) => string;
  formatAxis: (value: number) => string;
  emptySlotText: string;
  emptyText: string;
}

const SIZE = { width: 600, height: 180, padding: 14 };
// Powyżej tej wysokości w jednostkach SVG etykieta wartości nie zmieści się nad punktem, więc stoi pod nim.
const LABEL_ROOM = 30;

interface SeriesLook {
  readonly stroke: string;
  readonly fill: string;
  readonly color: string;
  readonly dash?: string;
}

const LOOKS: Record<LineChartStyle, SeriesLook> = {
  accent: { stroke: 'stroke-(--color-accent)', fill: 'bg-(--color-accent)', color: 'var(--color-accent)' },
  text: { stroke: 'stroke-(--color-text)', fill: 'bg-(--color-text)', color: 'var(--color-text)', dash: '8 6' },
  muted: { stroke: 'stroke-(--color-text-muted)', fill: 'bg-(--color-text-muted)', color: 'var(--color-text-muted)', dash: '0.1 6' },
};

// Liczby osi są w HTML, bo tekst w SVG z preserveAspectRatio="none" rozciągnąłby się razem z wykresem.
// Rozmiar zależy od szerokości wykresu, a nie ekranu. Poniżej 20rem siedem etykiet w text-sm nachodziłoby na siebie.
const axisNumber =
  'font-display text-sm leading-none font-semibold text-(--color-text-muted) tabular-nums @max-[20rem]:text-xs @md:text-base';
// Bez forced-color-adjust-none przeglądarka w trybie wymuszonych kolorów zamienia tło znacznika na tło strony i znacznik znika.
const forcedMarker = 'forced-color-adjust-none forced-colors:bg-[CanvasText]';
const forcedHalo = 'forced-color-adjust-none forced-colors:bg-[Canvas]';
// Siedem etykiet z dniem tygodnia nie mieści się obok siebie na wykresie węższym niż 36rem.
const alternateLabel = 'sm:@max-xl:hidden';
const triangle = '[clip-path:polygon(50%_0,100%_100%,0_100%)]';

function percent(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

// Szerokość w ch, czyli w cyfrach. Znak % jest szerszy od cyfry, więc liczy się podwójnie.
function textWidth(text: string): number {
  return text.length + text.split('%').length - 1;
}

// Tekst wyśrodkowany na x zatrzymuje się w szerokości wykresu, żeby nie wyszedł poza kartę.
function clampedLeft(x: number, text: string): string {
  const half = `${textWidth(text) / 2}ch`;
  return `clamp(${half}, ${percent(x, SIZE.width)}, calc(100% - ${half}))`;
}

// Liczba osi y jest wyśrodkowana na linii, ale przy górnej i dolnej krawędzi zatrzymuje się w wysokości wykresu.
function axisTop(position: number): string {
  return `clamp(0.5em, ${percent(position, SIZE.height)}, calc(100% - 0.5em))`;
}

interface AxisLabelProps {
  x: number;
  text: string;
  className?: string;
}

function AxisLabel({ x, text, className = '' }: AxisLabelProps) {
  return (
    <span
      data-axis-label
      className={`absolute top-0 -translate-x-1/2 whitespace-nowrap ${axisNumber} ${className}`}
      style={{ left: clampedLeft(x, text) }}
    >
      {text}
    </span>
  );
}

interface MarkerProps {
  style: LineChartStyle;
  last: boolean;
}

// Znaczniki są w HTML, bo kształty SVG przy preserveAspectRatio="none" rozciągają się w elipsy.
function Marker({ style, last }: MarkerProps) {
  const { fill } = LOOKS[style];
  if (style === 'muted') {
    return (
      <span className={`relative flex items-center justify-center ${last ? 'size-5' : 'size-4'}`}>
        <span aria-hidden="true" className={`absolute inset-0 bg-(--color-surface) ${triangle} ${forcedHalo}`} />
        <span data-marker={style} className={`relative mt-1 ${last ? 'size-3' : 'size-2'} ${fill} ${triangle} ${forcedMarker}`} />
      </span>
    );
  }
  const shape = style === 'accent' ? 'rounded-full' : 'rounded-none';
  const glow = last && style === 'accent' ? 'shadow-(--shadow-tab-glow)' : '';
  return (
    <span
      data-marker={style}
      className={`block border-2 border-(--color-surface) ${last ? 'size-3.5' : 'size-2.5'} ${shape} ${fill} ${glow} ${forcedMarker} forced-colors:border-[Canvas]`}
    />
  );
}

function LineSample({ style }: { style: LineChartStyle }) {
  const { stroke, dash } = LOOKS[style];
  return (
    <svg aria-hidden="true" width={24} height={6} viewBox="0 0 24 6" className="shrink-0">
      <line
        x1={2}
        x2={22}
        y1={3}
        y2={3}
        className={`${stroke} forced-colors:stroke-[CanvasText]`}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeDasharray={dash}
      />
    </svg>
  );
}

// Nowe dane zaczynają odczyt od domyślnego miejsca przez ponowne zamontowanie, bez efektu.
export function LineChart(props: LineChartProps) {
  const key = `${props.slots.length}|${props.series.map((series) => series.values.join(',')).join('|')}`;
  return <LineChartView key={key} {...props} />;
}

function LineChartView({
  label,
  slots,
  series,
  scale,
  valueLabels,
  separators,
  formatValue,
  formatAxis,
  emptySlotText,
  emptyText,
}: LineChartProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const idBase = `line-chart-${useId().replace(/[^\w-]/g, '')}`;
  const layout = lineChart(
    {
      slotCount: slots.length,
      series: series.map((entry) => entry.values),
      scale,
      valueLabels,
      axisLabels: slots.flatMap((slot, index) => (slot.axisLabel === undefined ? [] : [index])),
      separators,
    },
    SIZE,
  );
  if (layout.defaultIndex === null) {
    return <p className="font-display text-2xl text-(--color-text-muted)">{emptyText}</p>;
  }
  const active = picked ?? layout.defaultIndex;
  const top = layout.grid.at(-1);
  const several = series.length > 1;

  function slotValues(index: number, separator: string): string {
    const slot = slots[index];
    if (slot?.noValueText !== undefined && series.every((entry) => (entry.values[index] ?? null) === null)) {
      return slot.noValueText;
    }
    const texts = series.map((entry) => {
      const value = entry.values[index] ?? null;
      const text = value === null ? emptySlotText : formatValue(value);
      return several ? `${entry.label} ${text}` : text;
    });
    return [...texts, ...(slot?.detail === undefined ? [] : [slot.detail])].join(separator);
  }

  function pick(event: PointerEvent<HTMLDivElement>): void {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) {
      return;
    }
    const index = nearestSlot((event.clientX - rect.left) / rect.width, layout);
    if (index !== null) {
      setPicked(index);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    event.preventDefault();
    setPicked(stepSlot(active, event.key === 'ArrowLeft' ? -1 : 1, slots.length));
  }

  return (
    <div className="@container flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p aria-live="polite" data-readout className="font-display text-lg font-semibold text-(--color-text) tabular-nums sm:text-xl">
          {`${slots[active]?.readoutLabel ?? ''} · ${slotValues(active, ' · ')}`}
        </p>
        {several && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {series.map((entry) => (
              <li key={entry.id} className="flex items-center gap-1.5 text-sm text-(--color-text-muted)">
                <Marker style={entry.style} last={false} />
                <LineSample style={entry.style} />
                {entry.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2">
        <div aria-hidden="true" className="relative">
          <span className={`invisible block ${axisNumber}`}>{top === undefined ? '' : formatAxis(top.value)}</span>
          {layout.grid.map((tick) => (
            <span key={tick.value} className={`absolute right-0 -translate-y-1/2 ${axisNumber}`} style={{ top: axisTop(tick.position) }}>
              {formatAxis(tick.value)}
            </span>
          ))}
        </div>
        <div
          role="group"
          aria-label={pl.chartReadout}
          tabIndex={0}
          data-plot
          onKeyDown={onKeyDown}
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse') {
              pick(event);
            }
          }}
          onPointerDown={(event) => {
            if (event.pointerType !== 'mouse') {
              pick(event);
            }
          }}
          className="relative h-44 min-w-0 rounded-(--radius-chip) bg-(--color-bg)/55"
        >
          <svg
            role="img"
            aria-label={label}
            viewBox={`0 0 ${SIZE.width} ${SIZE.height}`}
            preserveAspectRatio="none"
            className="absolute inset-0 block size-full"
          >
            <defs>
              {series.map((entry, index) => (
                <linearGradient key={entry.id} id={`${idBase}-${index}`} x1={0} y1={0} x2={0} y2={1}>
                  <stop offset={0} style={{ stopColor: LOOKS[entry.style].color, stopOpacity: 0.3 }} />
                  <stop offset={1} style={{ stopColor: LOOKS[entry.style].color, stopOpacity: 0 }} />
                </linearGradient>
              ))}
            </defs>
            {layout.grid.map((tick) => (
              <line
                key={tick.value}
                data-grid
                x1={0}
                x2={SIZE.width}
                y1={tick.position}
                y2={tick.position}
                className="stroke-(--color-border) forced-colors:stroke-[GrayText]"
                strokeWidth={1}
                strokeDasharray="4 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {layout.separators.map((x) => (
              <line
                key={x}
                data-separator
                x1={x}
                x2={x}
                y1={0}
                y2={SIZE.height}
                className="stroke-(--color-border) forced-colors:stroke-[GrayText]"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {layout.series.map(
              (entry, index) =>
                entry.area && (
                  <path
                    key={series[index]?.id ?? index}
                    d={entry.area}
                    fill={`url(#${idBase}-${index})`}
                    className="forced-colors:hidden"
                  />
                ),
            )}
            {picked !== null && (
              <line
                data-guide
                x1={layout.slots[picked]}
                x2={layout.slots[picked]}
                y1={0}
                y2={SIZE.height}
                className="stroke-(--color-text-muted) forced-colors:stroke-[CanvasText]"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {layout.series.map((entry, index) => {
              const style = series[index]?.style ?? 'accent';
              return (
                entry.path && (
                  <path
                    key={series[index]?.id ?? index}
                    data-series={series[index]?.id}
                    d={entry.path}
                    className={`fill-none ${LOOKS[style].stroke} forced-colors:stroke-[CanvasText]`}
                    strokeWidth={2.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeDasharray={LOOKS[style].dash}
                    vectorEffect="non-scaling-stroke"
                  />
                )
              );
            })}
          </svg>
          {layout.series.flatMap((entry, index) => {
            const style = series[index]?.style ?? 'accent';
            const last = entry.points.at(-1);
            const shown = layout.showDots ? entry.points : entry.points.slice(-1);
            return shown.map((point) => (
              <span
                key={`${series[index]?.id ?? index}-${point.index}`}
                aria-hidden="true"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: percent(point.x, SIZE.width), top: percent(point.y, SIZE.height) }}
              >
                <Marker style={style} last={point === last} />
              </span>
            ));
          })}
          {layout.series.flatMap((entry, index) =>
            entry.valueLabels.map((point) => {
              const text = formatValue(point.value);
              const below = point.y < LABEL_ROOM;
              return (
                <span
                  key={`${series[index]?.id ?? index}-${point.index}`}
                  aria-hidden="true"
                  data-value-label
                  className={`pointer-events-none absolute -translate-x-1/2 ${below ? 'translate-y-2.5' : '-translate-y-[calc(100%+0.625rem)]'} font-display text-sm leading-none font-semibold whitespace-nowrap text-(--color-text) tabular-nums @max-[20rem]:text-xs @md:text-base`}
                  style={{ left: clampedLeft(point.x, text), top: percent(point.y, SIZE.height) }}
                >
                  {text}
                </span>
              );
            }),
          )}
        </div>
        <div aria-hidden="true" className="relative col-start-2">
          <span className={`invisible block ${axisNumber}`}>0</span>
          {layout.axisLabels.map((tick, position) => {
            const { axisLabel = '', axisLabelShort } = slots[tick.value] ?? {};
            if (axisLabelShort === undefined) {
              return <AxisLabel key={tick.value} x={tick.position} text={axisLabel} />;
            }
            const alternate = position % 2 === 1 && position < layout.axisLabels.length - 1;
            return (
              <Fragment key={tick.value}>
                <AxisLabel x={tick.position} text={axisLabelShort} className="sm:hidden" />
                <AxisLabel x={tick.position} text={axisLabel} className={alternate ? `max-sm:hidden ${alternateLabel}` : 'max-sm:hidden'} />
              </Fragment>
            );
          })}
        </div>
      </div>
      <ol className="sr-only">
        {slots.map((slot, index) => (
          <li key={index}>{`${slot.srLabel}: ${slotValues(index, ', ')}`}</li>
        ))}
      </ol>
    </div>
  );
}
