import type * as React from "react";
import { cn } from "@/lib/utils";

export function Stat({
  label,
  value,
  tone,
  className,
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col-reverse", className)}>
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className={cn("font-display text-2xl font-bold tracking-tight tabular-nums", tone)}>
        {value}
      </dd>
    </div>
  );
}
