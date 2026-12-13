"use client";

import * as React from "react";

export interface ChartDatum {
  label: string;
  value: number;
  tone?: "emerald" | "cyan" | "amber" | "red" | "slate";
  sublabel?: string;
}

const TONE_CLASS: Record<NonNullable<ChartDatum["tone"]>, string> = {
  emerald: "bg-emerald-500",
  cyan: "bg-cyan-400",
  amber: "bg-amber-400",
  red: "bg-red-500",
  slate: "bg-slate-400",
};

export function BarDistributionChart({
  title,
  subtitle,
  data,
  emptyLabel = "No persisted data recorded for this breakdown.",
}: {
  title: string;
  subtitle?: string;
  data: ChartDatum[];
  emptyLabel?: string;
}) {
  const total = React.useMemo(() => data.reduce((sum, item) => sum + item.value, 0), [data]);
  const maxVal = React.useMemo(() => Math.max(1, ...data.map((item) => item.value)), [data]);

  if (data.length === 0 || total === 0) {
    return (
      <div
        className="rounded-lg border border-border bg-card/60 p-4"
        role="region"
        aria-label={title}
      >
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex h-32 items-center justify-center rounded border border-dashed border-border/80 bg-background/40 px-4 text-center text-xs text-muted-foreground">
          {emptyLabel}
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-lg border border-border bg-card/60 p-4"
      role="region"
      aria-label={title}
    >
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <span className="font-mono text-xs text-muted-foreground">Total: {total}</span>
      </div>

      <div className="space-y-2.5">
        {data.map((item) => {
          const widthPct =
            item.value === 0 ? 0 : Math.max(4, Math.round((item.value / maxVal) * 100));
          const barClass = TONE_CLASS[item.tone ?? "cyan"];
          return (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-mono text-foreground">{item.label}</span>
                <span className="shrink-0 font-mono text-muted-foreground">
                  {item.value}
                  {item.sublabel ? ` (${item.sublabel})` : ""}
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-secondary/70"
                role="progressbar"
                aria-label={item.label}
                aria-valuenow={item.value}
                aria-valuemin={0}
                aria-valuemax={maxVal}
              >
                <div
                  className={`h-full rounded-full transition-all ${barClass}`}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface TrendSeriesPoint {
  label: string;
  primary: number;
  secondary?: number;
}

export function TrendTimelineChart({
  title,
  subtitle,
  primaryLabel,
  secondaryLabel,
  points,
  emptyLabel = "No persisted timestamped events exist in the selected date window.",
}: {
  title: string;
  subtitle?: string;
  primaryLabel: string;
  secondaryLabel?: string;
  points: TrendSeriesPoint[];
  emptyLabel?: string;
}) {
  const maxVal = React.useMemo(
    () => Math.max(1, ...points.flatMap((p) => [p.primary, p.secondary ?? 0])),
    [points],
  );

  if (points.length === 0) {
    return (
      <div
        className="rounded-lg border border-border bg-card/60 p-4"
        role="region"
        aria-label={title}
      >
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex h-36 items-center justify-center rounded border border-dashed border-border/80 bg-background/40 px-4 text-center text-xs text-muted-foreground">
          {emptyLabel}
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-lg border border-border bg-card/60 p-4"
      role="region"
      aria-label={title}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-cyan-400" />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />
              {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="flex min-w-[320px] items-end gap-2 pt-4" style={{ height: "160px" }}>
          {points.map((pt) => {
            const pHeight =
              pt.primary === 0 ? 2 : Math.max(8, Math.round((pt.primary / maxVal) * 108));
            const sHeight =
              pt.secondary === undefined || pt.secondary === 0
                ? 0
                : Math.max(6, Math.round((pt.secondary / maxVal) * 108));
            return (
              <div
                key={pt.label}
                className="flex flex-1 flex-col items-center justify-end gap-1"
                title={`${pt.label}: ${primaryLabel}=${pt.primary}${
                  secondaryLabel !== undefined && pt.secondary !== undefined
                    ? `, ${secondaryLabel}=${pt.secondary}`
                    : ""
                }`}
              >
                <div className="flex items-end gap-1">
                  <div
                    className="w-3.5 rounded-t bg-cyan-400/90 transition-all sm:w-4"
                    style={{ height: `${pHeight}px` }}
                  />
                  {secondaryLabel && pt.secondary !== undefined && (
                    <div
                      className="w-3.5 rounded-t bg-amber-400/90 transition-all sm:w-4"
                      style={{ height: `${sHeight}px` }}
                    />
                  )}
                </div>
                <span className="font-mono text-[10px] text-foreground">{pt.primary}</span>
                <span className="max-w-full truncate font-mono text-[9px] text-muted-foreground">
                  {pt.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
