import { ChevronLeft, ChevronRight, CodeXml } from "lucide-react";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import agentsDark from "./screens/agents-dark.webp";
import agentsLight from "./screens/agents-light.webp";
import benchmarkRunDark from "./screens/benchmark-run-dark.webp";
import benchmarkRunLight from "./screens/benchmark-run-light.webp";
import benchmarksDark from "./screens/benchmarks-dark.webp";
import benchmarksLight from "./screens/benchmarks-light.webp";
import chatDark from "./screens/chat-dark.webp";
import chatLight from "./screens/chat-light.webp";
import chatSetupDark from "./screens/chat-setup-dark.webp";
import chatSetupLight from "./screens/chat-setup-light.webp";
import embeddingsDark from "./screens/embeddings-dark.webp";
import embeddingsLight from "./screens/embeddings-light.webp";
import libraryDark from "./screens/library-dark.webp";
import libraryLight from "./screens/library-light.webp";
import systemDesignDark from "./screens/system-design-dark.webp";
import systemDesignLight from "./screens/system-design-light.webp";

const SOURCE_URL = "https://github.com/ruandut/exploring-rag";
const INTERVAL_MS = 6000;

/**
 * Real screens from a made-up account (acceptance/scripts/screenshots.ts), so visitors who can't
 * sign in still see what RAG Lab does (spec 0016). Light and dark, following the theme.
 */
const SLIDES = [
  {
    page: "Chat",
    title: "Watch the agent think",
    body: "Every answer streams live: the model's thinking, each tool call, the chunks it retrieved with their scores, and tokens as they arrive. Citations point back to the document and chunk.",
    dark: chatDark,
    light: chatLight,
  },
  {
    page: "Chat setup",
    title: "Pick what answers",
    body: "Each chat chooses an agent, the embedding it searches (or none, to ask the bare model) and the model, from any OpenAI-compatible, Anthropic or Google connection.",
    dark: chatSetupDark,
    light: chatSetupLight,
  },
  {
    page: "Library",
    title: "Your documents, in folders",
    body: "Upload PDFs, Word files and Markdown into folders. Each one is parsed, chunked and embedded in the background, with its status updating live.",
    dark: libraryDark,
    light: libraryLight,
  },
  {
    page: "Embeddings",
    title: "One library, many indexes",
    body: "Index the same folders with different embedding models and chunk sizes, side by side in pgvector, and compare how each one retrieves.",
    dark: embeddingsDark,
    light: embeddingsLight,
  },
  {
    page: "Agents",
    title: "RAG strategies as settings",
    body: "An agent is a system message plus retrieval options: top-k, hybrid keyword and vector search, reranking and query rewriting, with or without tool calling.",
    dark: agentsDark,
    light: agentsLight,
  },
  {
    page: "Benchmarks",
    title: "Questions with known answers",
    body: "Suites of questions, the documents that answer them and rubrics for an LLM judge, imported from JSONL or written by hand.",
    dark: benchmarksDark,
    light: benchmarksLight,
  },
  {
    page: "A benchmark run",
    title: "Scores you can compare",
    body: "Run a suite against an agent, embedding and model: retrieval hit rate, answer correctness and faithfulness per case, with timings, tokens and boundaries that pass or fail.",
    dark: benchmarkRunDark,
    light: benchmarkRunLight,
  },
  {
    page: "System Design",
    title: "How it all fits together",
    body: "The architecture as a live diagram: Django, Channels, Hatchet, Postgres with pgvector and the React app, with each RAG step and spec's status.",
    dark: systemDesignDark,
    light: systemDesignLight,
  },
];

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function Walkthrough({ className }: { className?: string }) {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "dark" ? "dark" : "light";
  const [index, setIndex] = useState(0);
  // Only load a screen once it's shown or next, so the sign-in page stays light.
  const [loaded, setLoaded] = useState(() => new Set([0, 1]));
  const [paused, setPaused] = useState(false);
  const [autoplay] = useState(() => !prefersReducedMotion());
  const touchStart = useRef<number | null>(null);

  const go = useCallback((next: number) => {
    const target = (next + SLIDES.length) % SLIDES.length;
    setIndex(target);
    setLoaded((seen) => new Set(seen).add(target).add((target + 1) % SLIDES.length));
  }, []);

  useEffect(() => {
    if (!autoplay || paused) return;
    const timer = window.setTimeout(() => go(index + 1), INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [autoplay, paused, index, go]);

  const slide = SLIDES[index];

  return (
    <section
      aria-roledescription="carousel"
      aria-label="A look inside RAG Lab"
      className={cn("flex min-w-0 flex-col gap-6", className)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") go(index - 1);
        if (e.key === "ArrowRight") go(index + 1);
      }}
    >
      <div className="space-y-2">
        <p className="text-xs font-medium tracking-wider text-primary uppercase">A look inside</p>
        <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
          Learn retrieval-augmented generation by building it
        </h2>
        <p className="max-w-prose text-sm text-muted-foreground">
          A Django and React lab for RAG: upload documents, try embedding models and retrieval
          strategies, watch agents think, and benchmark the results. Sign-in is private, so here's
          what's behind it.
        </p>
      </div>

      <div
        className="relative overflow-hidden rounded-xl border bg-background shadow-2xl ring-1 shadow-black/10 ring-black/5 dark:shadow-black/50 dark:ring-white/5"
        onTouchStart={(e) => (touchStart.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchStart.current === null) return;
          const moved = e.changedTouches[0].clientX - touchStart.current;
          if (Math.abs(moved) > 40) go(index + (moved < 0 ? 1 : -1));
          touchStart.current = null;
        }}
      >
        <div className="flex items-center gap-2 border-b bg-muted/60 px-3 py-2">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-red-400/80" />
            <span className="size-2.5 rounded-full bg-amber-400/80" />
            <span className="size-2.5 rounded-full bg-emerald-400/80" />
          </span>
          <span className="mx-auto min-w-0 truncate rounded-md bg-background/80 px-3 py-0.5 text-xs text-muted-foreground">
            RAG Lab · {slide.page}
          </span>
          <span className="w-10" aria-hidden />
        </div>
        <div className="relative aspect-[16/10] bg-muted">
          {SLIDES.map((item, i) =>
            loaded.has(i) ? (
              <img
                key={item.page}
                src={item[theme]}
                alt={`${item.page} screen`}
                aria-hidden={i !== index}
                decoding="async"
                className={cn(
                  "absolute inset-0 size-full object-cover object-top-left transition-all duration-700 ease-out motion-reduce:transition-none",
                  i === index ? "scale-100 opacity-100" : "scale-[1.02] opacity-0",
                )}
              />
            ) : null,
          )}
        </div>
      </div>

      <div className="flex items-start gap-4">
        <div className="min-h-24 min-w-0 flex-1" aria-live="polite">
          <h3 className="font-semibold">{slide.title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{slide.body}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous screen"
            onClick={() => go(index - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next screen"
            onClick={() => go(index + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex gap-1.5" role="tablist" aria-label="Screens">
          {SLIDES.map((item, i) => (
            <button
              key={item.page}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={item.page}
              title={item.page}
              onClick={() => go(i)}
              className={cn(
                "relative h-1.5 overflow-hidden rounded-full bg-foreground/15 transition-all duration-300",
                i === index ? "w-10" : "w-4 hover:bg-foreground/30",
              )}
            >
              {i === index && (
                <span
                  key={`${index}-${paused}`}
                  className={cn(
                    "absolute inset-y-0 left-0 rounded-full bg-primary",
                    autoplay && !paused
                      ? "animate-[walkthrough-progress_linear_forwards]"
                      : "w-full",
                  )}
                  style={
                    autoplay && !paused ? { animationDuration: `${INTERVAL_MS}ms` } : undefined
                  }
                />
              )}
            </button>
          ))}
        </div>
        <p className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>Demo data, made up for these screens.</span>
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
          >
            <CodeXml className="size-3.5" /> Source code
          </a>
        </p>
      </div>
    </section>
  );
}
