import { cn } from "@/lib/utils";

/** Four scan ticks in a cobalt square: the same strip used to chart repository data. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("h-8 w-8", className)} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#2536d4" />
      <g fill="#fff">
        <rect x="7" y="13" width="3" height="12" rx="1.5" />
        <rect x="12" y="7" width="3" height="18" rx="1.5" />
        <rect x="17" y="16" width="3" height="9" rx="1.5" />
        <rect x="22" y="11" width="3" height="14" rx="1.5" opacity="0.55" />
      </g>
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-[17px] font-bold tracking-tight">RepoSentinel</span>
    </span>
  );
}
