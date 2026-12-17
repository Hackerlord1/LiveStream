"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * A titled row that scrolls sideways (swipe, trackpad, or the arrows on hover).
 * `href` makes the title a link to the full list.
 */
export function Row({ title, href, children, gap = "gap-3 sm:gap-4" }: { title: ReactNode; href?: string; children: ReactNode; gap?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const scrollBy = (direction: 1 | -1) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: "smooth" });
  };

  const heading = (
    <span className="flex items-center gap-3">
      <span aria-hidden className="h-6 w-1 rounded-full bg-[var(--cine-gold)]" />
      <span className="cine-display text-[1.9rem] sm:text-[2.2rem]">{title}</span>
      {href && <ChevronRight className="h-6 w-6 text-[var(--cine-muted)] transition-transform group-hover/title:translate-x-1 group-hover/title:text-[var(--cine-gold)]" />}
    </span>
  );

  return (
    <section className="group/row relative">
      <h2 className="mb-3 px-4 sm:mb-4 sm:px-10 lg:px-14">
        {href ? (
          <Link href={href} className="group/title inline-block outline-none focus-visible:underline">
            {heading}
          </Link>
        ) : (
          heading
        )}
      </h2>
      <div className="relative">
        <div ref={scroller} className={`cine-scroller flex overflow-x-auto px-4 pb-6 pt-2 sm:px-10 lg:px-14 ${gap}`}>
          {children}
        </div>
        <ArrowButton side="left" onClick={() => scrollBy(-1)} />
        <ArrowButton side="right" onClick={() => scrollBy(1)} />
      </div>
    </section>
  );
}

function ArrowButton({ side, onClick }: { side: "left" | "right"; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === "left" ? "Scroll left" : "Scroll right"}
      className={`absolute top-0 bottom-6 z-10 hidden w-12 items-center justify-center text-white opacity-0 transition-opacity duration-200 hover:text-[var(--cine-gold)] focus-visible:opacity-100 group-hover/row:opacity-100 sm:flex lg:w-14 ${
        side === "left" ? "left-0 bg-gradient-to-r from-[var(--cine-bg)] to-transparent" : "right-0 bg-gradient-to-l from-[var(--cine-bg)] to-transparent"
      }`}
    >
      <Icon className="h-9 w-9 drop-shadow-lg" />
    </button>
  );
}

/** Placeholder row while the page loads. */
export function RowSkeleton({ wide = false }: { wide?: boolean }) {
  return (
    <div className="px-4 sm:px-10 lg:px-14" aria-hidden>
      <div className="cine-skeleton mb-4 h-7 w-48 rounded" />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={`cine-skeleton flex-shrink-0 rounded-xl ${wide ? "aspect-video w-[340px]" : "aspect-[2/3] w-[38vw] max-w-[200px] sm:w-[200px]"}`} />
        ))}
      </div>
    </div>
  );
}
