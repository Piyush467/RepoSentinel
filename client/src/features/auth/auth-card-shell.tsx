import * as React from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";

interface AuthCardShellProps {
  title: string;
  description: string;
  footerPrompt: string;
  footerLinkLabel: string;
  footerLinkHref: string;
  children: React.ReactNode;
}

// Decorative strip heights (percent). Fixed so server and client render the same markup.
const STRIP = [
  38, 52, 44, 70, 58, 36, 82, 64, 48, 90, 56, 42, 66, 100, 72, 50, 34, 60, 76, 46, 68, 40, 84, 54,
  62, 38, 74, 92, 52, 44, 58, 80,
];

export function AuthCardShell({
  title,
  description,
  footerPrompt,
  footerLinkLabel,
  footerLinkHref,
  children,
}: AuthCardShellProps) {
  return (
    <div className="grid grid-cols-1 min-h-screen bg-card lg:grid-cols-[1.05fr_1fr]">
      <aside className="m-3 hidden flex-col justify-between overflow-hidden rounded-3xl bg-primary p-12 text-white lg:flex">
        <Link href="/" className="self-start rounded-lg">
          <Logo className="[&_rect:first-child]:fill-white/15" />
        </Link>
        <div>
          <p className="font-display text-5xl leading-[1.02] font-bold tracking-tight xl:text-6xl">
            Every line,
            <br />
            accounted for.
          </p>
          <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-white/75">
            Map your codebase, find what&apos;s risky and ask questions that come back with file and
            line references.
          </p>
        </div>
        <div className="flex h-28 items-end gap-1" aria-hidden="true">
          {STRIP.map((height, i) => (
            <span
              key={i}
              className="animate-tick flex-1 rounded-full bg-white"
              style={{
                height: `${height}%`,
                opacity: 0.2 + (height / 100) * 0.55,
                animationDelay: `${i * 18}ms`,
              }}
            />
          ))}
        </div>
      </aside>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="animate-rise w-full max-w-sm">
          <Link href="/" className="mb-10 inline-block rounded-lg lg:hidden">
            <Logo />
          </Link>
          <h1 className="text-[32px] leading-tight font-bold">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{description}</p>
          <div className="mt-8">{children}</div>
          <p className="mt-6 text-[13px] text-muted-foreground">
            {footerPrompt}{" "}
            <Link
              href={footerLinkHref}
              className="font-semibold text-primary underline-offset-4 hover:underline"
            >
              {footerLinkLabel}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
