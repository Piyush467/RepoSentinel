import Link from "next/link";
import { ArrowRight, Check, CornerDownRight } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

// Illustrative file heights/severities for the hero strip. Deterministic, so SSR matches.
const HERO_STRIP = Array.from({ length: 120 }, (_, i) => {
  const height = 28 + ((i * 37) % 53) + ((i * 11) % 19);
  const color =
    i % 41 === 7 ? "bg-danger" : i % 23 === 5 ? "bg-high" : i % 17 === 3 ? "bg-primary" : "";
  return { height: Math.max(40, Math.min(100, height)), color: color || "bg-foreground/12" };
});

const PREVIEW_FILES = [
  { path: "src/auth/session.ts", tone: "bg-danger", note: "Hardcoded secret" },
  { path: "src/api/upload.ts", tone: "bg-high", note: "Unchecked archive path" },
  { path: "src/db/queries.ts", tone: "bg-warning", note: "Complex function" },
  { path: "src/ui/table.tsx", tone: "bg-success", note: "Clean" },
  { path: "src/utils/dates.ts", tone: "bg-success", note: "Clean" },
];

const STEPS = [
  {
    title: "Add a repository",
    body: "Upload a ZIP or paste a public GitHub URL. Nothing to install in your project.",
  },
  {
    title: "Let it read",
    body: "Symbols and imports are mapped, dependencies are checked and the code is indexed for search.",
  },
  {
    title: "Act on what it finds",
    body: "Triage findings, ask questions, review proposed patches and export a report.",
  },
];

const PRINCIPLES = [
  ["Patches are proposals", "Suggested fixes are shown as diffs. Your files are never changed."],
  [
    "Secrets stay masked",
    "Recognised credentials are redacted in findings and left out of the index.",
  ],
  [
    "Search runs on your server",
    "Code embeddings are computed locally, without a paid embedding API.",
  ],
] as const;

export function LandingPage() {
  return (
    <div className="min-h-screen overflow-x-clip bg-card">
      <header className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-1 sm:gap-2">
          <a
            href="#how-it-works"
            className="hidden rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground sm:block"
          >
            How it works
          </a>
          <Button asChild variant="ghost">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/register">Get started</Link>
          </Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pt-14 sm:px-8 sm:pt-20">
          <div className="animate-rise grid grid-cols-1 items-end gap-8 lg:grid-cols-[1.5fr_1fr]">
            <h1 className="text-[52px] leading-[0.95] font-bold tracking-[-0.035em] sm:text-7xl lg:text-[92px]">
              Every line,
              <br />
              <span className="text-primary">accounted for.</span>
            </h1>
            <div className="lg:pb-3">
              <p className="max-w-md text-[17px] leading-relaxed text-muted-foreground">
                RepoSentinel reads your whole repository, shows how it fits together and points to
                the exact file and line where something is wrong.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Button asChild size="lg">
                  <Link href="/register">
                    Analyse a repository
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">Sign in</Link>
                </Button>
              </div>
            </div>
          </div>

          <div className="mt-16 flex h-20 items-end gap-[3px] sm:h-28" aria-hidden="true">
            {HERO_STRIP.map((tick, i) => (
              <span
                key={i}
                className={`animate-tick min-w-0 flex-1 rounded-t-full ${tick.color} ${i % 2 ? "hidden sm:block" : ""}`}
                style={{ height: `${tick.height}%`, animationDelay: `${i * 7}ms` }}
              />
            ))}
          </div>

          <figure className="rounded-b-3xl border border-border bg-subtle p-3 sm:p-5">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1.35fr]">
              <div className="rounded-2xl border border-border bg-card p-2">
                {PREVIEW_FILES.map((file, i) => (
                  <div
                    key={file.path}
                    className={`flex items-center gap-3 rounded-xl px-3 py-3 ${i === 0 ? "bg-muted" : ""}`}
                  >
                    <span className={`h-7 w-1 shrink-0 rounded-full ${file.tone}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs">{file.path}</span>
                      <span className="block text-xs text-muted-foreground">{file.note}</span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="min-w-0 rounded-2xl border border-border bg-card p-5 sm:p-7">
                <p className="text-[13px] text-muted-foreground">You ask</p>
                <p className="font-display mt-1 text-xl font-semibold sm:text-2xl">
                  Where are sessions signed, and is it safe?
                </p>
                <p className="mt-5 text-[15px] leading-relaxed">
                  Sessions are signed in{" "}
                  <code className="font-mono text-[13px]">createSession</code>. The signing key is
                  written directly into the source, so anyone with read access can forge a login.
                </p>
                <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-subtle py-3 font-mono text-xs leading-6">
                  <div className="px-4 text-muted-foreground">
                    13&nbsp;&nbsp;export function createSession(user) {"{"}
                  </div>
                  <div className="border-l-2 border-danger bg-danger/8 px-[14px] whitespace-pre">
                    {'14    return sign(user, "sk_live_••••••••");'}
                  </div>
                  <div className="px-4 text-muted-foreground">15&nbsp;&nbsp;{"}"}</div>
                </div>
                <p className="mt-4 flex items-center gap-2 text-[13px] font-semibold text-primary">
                  <CornerDownRight className="h-4 w-4" />
                  <span className="font-mono text-xs">src/auth/session.ts:14</span>
                </p>
              </div>
            </div>
            <figcaption className="px-2 pt-3 text-xs text-muted-foreground">
              Illustration with sample code.
            </figcaption>
          </figure>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-28 sm:px-8">
          <h2 className="max-w-2xl text-4xl leading-[1.05] font-bold sm:text-5xl">
            One reading of your code, six ways to use it.
          </h2>
          <dl className="mt-12 grid grid-cols-1 border-t border-border sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Code map", "Functions, classes and imports, drawn as a graph you can walk."],
              ["Ask your code", "Plain questions, answered with citations you can open."],
              ["Security", "Leaked secrets, risky patterns and vulnerable packages."],
              ["Quality", "The complex, duplicated and hard-to-change parts, ranked."],
              ["AI review", "Findings and patch proposals grounded in real lines."],
              ["Change impact", "What else moves when you touch a file."],
            ].map(([term, detail]) => (
              <div key={term} className="border-b border-border py-7 pr-8">
                <dt className="font-display text-xl font-semibold">{term}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-muted-foreground">{detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="how-it-works" className="scroll-mt-6 bg-background py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="text-4xl font-bold sm:text-5xl">How it works</h2>
            <ol className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
              {STEPS.map((step, i) => (
                <li key={step.title} className="rounded-2xl bg-card p-7">
                  <span className="font-display text-6xl font-bold text-primary">{i + 1}</span>
                  <h3 className="font-display mt-10 text-xl font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="p-3">
          <div className="rounded-3xl bg-brand px-6 py-20 text-white sm:px-14">
            <div className="mx-auto grid grid-cols-1 max-w-5xl gap-14 lg:grid-cols-2">
              <div>
                <h2 className="text-4xl leading-[1.05] font-bold sm:text-5xl">
                  Careful with your code.
                </h2>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="mt-8 border-transparent bg-white text-brand hover:bg-white/90"
                >
                  <Link href="/register">
                    Create your account
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
              <ul className="space-y-7">
                {PRINCIPLES.map(([title, body]) => (
                  <li key={title} className="flex gap-4">
                    <Check className="mt-1 h-5 w-5 shrink-0" />
                    <span>
                      <span className="block text-lg font-semibold">{title}</span>
                      <span className="mt-1 block text-sm leading-relaxed text-white/75">
                        {body}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <Logo />
        <p className="text-[13px] text-muted-foreground">
          Repository intelligence for JavaScript, TypeScript and Python.
        </p>
      </footer>
    </div>
  );
}
