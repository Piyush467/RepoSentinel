import { cn } from "@/lib/utils";

export interface TickSegment {
  label: string;
  value: number;
  /** Background utility class, e.g. "bg-danger". */
  color: string;
}

/** Shares `ticks` between segments in proportion to value; every non-zero segment gets one. */
function allocate(segments: TickSegment[], ticks: number): string[] {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0) return Array<string>(ticks).fill("bg-border");

  const active = segments.filter((s) => s.value > 0);
  const counts = active.map((s) => Math.max(1, Math.floor((s.value / total) * ticks)));
  let spare = ticks - counts.reduce((a, b) => a + b, 0);
  const largest = counts.indexOf(Math.max(...counts));
  counts[largest] = Math.max(1, counts[largest]! + spare);
  spare = 0;

  return active.flatMap((s, i) => Array<string>(counts[i]!).fill(s.color));
}

export function TickStrip({
  segments,
  ticks = 72,
  legend = true,
  className,
}: {
  segments: TickSegment[];
  ticks?: number;
  legend?: boolean;
  className?: string;
}) {
  const colors = allocate(segments, ticks);
  const description = segments.map((s) => `${s.label}: ${s.value}`).join(", ");

  return (
    <div className={className}>
      <div className="flex h-9 items-end gap-[2px]" role="img" aria-label={description}>
        {colors.map((color, i) => (
          <span
            key={i}
            className={cn("animate-tick h-full min-w-0 flex-1 rounded-full", color)}
            style={{ animationDelay: `${i * 6}ms` }}
          />
        ))}
      </div>
      {legend && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
          {segments.map((s) => (
            <li key={s.label} className="flex items-center gap-1.5">
              <span className={cn("h-2.5 w-1 rounded-full", s.color)} />
              <span className="text-muted-foreground">{s.label}</span>
              <span className="font-semibold tabular-nums">{s.value.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
