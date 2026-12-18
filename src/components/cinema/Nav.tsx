"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bookmark, Clapperboard, Film, Home, Search, Tv, X } from "lucide-react";
import SantaHat from "@/components/festive/SantaHat";
import Snowfall from "@/components/festive/Snowfall";
import { moviesHref, type Tab } from "./types";

const TABS: { tab: Tab; label: string; icon: typeof Home }[] = [
  { tab: "home", label: "Home", icon: Home },
  { tab: "movies", label: "Movies", icon: Film },
  { tab: "shows", label: "Shows", icon: Clapperboard },
  { tab: "list", label: "My List", icon: Bookmark },
];

/** Floating pill navigation: the page's tabs, search, and the way back to live TV. */
export default function Nav({ tab, query }: { tab: Tab; query: string }) {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(Boolean(query));
  const [text, setText] = useState(query);
  const inputRef = useRef<HTMLInputElement>(null);

  // The URL's search changed (Back button, a link): show it in the box
  const [prevQuery, setPrevQuery] = useState(query);
  if (query !== prevQuery) {
    setPrevQuery(query);
    setText(query);
    if (query) setSearchOpen(true);
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Search as you type (debounced); clearing the box returns to the tab
  useEffect(() => {
    const q = text.trim();
    if (q === query) return;
    const timer = setTimeout(() => router.replace(moviesHref({ tab: q ? "home" : tab, q: q || null }), { scroll: false }), 350);
    return () => clearTimeout(timer);
  }, [text, query, tab, router]);

  function openSearch() {
    setSearchOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function closeSearch() {
    setText("");
    setSearchOpen(false);
  }

  const glass = scrolled
    ? "bg-[#14110d]/85 ring-white/10 shadow-[0_10px_40px_-10px_rgba(0,0,0,0.8)]"
    : "bg-white/10 ring-white/15";

  return (
    <header className="fixed inset-x-0 top-0 z-50 flex items-start justify-between gap-3 px-3 pt-3 sm:px-8 sm:pt-5 lg:px-12">
      {/* Same wordmark as the site's main header, as plain text. On phones it makes room for the open search box */}
      <Link
        href="/"
        className={`${searchOpen ? "hidden sm:flex" : "flex"} h-12 items-center text-lg font-extrabold tracking-tight text-[var(--brand-red)]! drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] sm:text-2xl`}
      >
        <span className="relative">
          <SantaHat />
          BraveStream
        </span>
      </Link>
      <Snowfall />

      <nav className={`flex h-12 min-w-0 items-center gap-0.5 rounded-full p-1 ring-1 backdrop-blur-xl transition-colors ${glass}`} aria-label="Movies & Shows">
        {searchOpen ? (
          <div className="flex w-[min(68vw,420px)] items-center gap-2 pl-3 pr-1">
            <Search className="h-4 w-4 flex-shrink-0 text-white/60" />
            <input
              ref={inputRef}
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && closeSearch()}
              placeholder="Search movies & shows…"
              aria-label="Search movies and shows"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none placeholder:text-white/45 [&::-webkit-search-cancel-button]:hidden"
            />
            <button type="button" onClick={closeSearch} aria-label="Close search" className="flex h-9 w-9 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            {TABS.map(({ tab: t, label, icon: Icon }) => {
              const active = t === tab && !query;
              return (
                <Link
                  key={t}
                  href={moviesHref({ tab: t })}
                  scroll
                  aria-current={active ? "page" : undefined}
                  className={`flex h-10 items-center gap-2 rounded-full px-3 text-[15px] font-semibold transition-colors sm:px-5 ${
                    active ? "bg-white text-black! shadow" : "text-white/70! hover:text-white!"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "" : "sm:hidden"}`} />
                  <span className="hidden sm:inline">{label}</span>
                </Link>
              );
            })}
            <span className="mx-1 hidden h-6 w-px bg-white/20 sm:block" />
            <button type="button" onClick={openSearch} aria-label="Search" className="flex h-10 w-10 items-center justify-center rounded-full text-white/75 hover:bg-white/10 hover:text-white">
              <Search className="h-[18px] w-[18px]" />
            </button>
            <Link href="/iptv/channels" aria-label="Live TV" title="Live TV" className="flex h-10 w-10 items-center justify-center rounded-full text-white/75! hover:bg-white/10 hover:text-white!">
              <Tv className="h-[18px] w-[18px]" />
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
