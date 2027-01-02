"use client";

import { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import type { UserView } from "@/lib/types";
import { SessionBar } from "./study/SessionBar";
import { Icon } from "./Icon";
import { SearchPalette } from "./search/SearchPalette";
import { UserMenu } from "./UserMenu";

interface Props {
  user: UserView;
  navOpen: boolean;
  onToggleNav: () => void;
  onAskAi: (prefill?: string) => void;
}

export const TopBar = forwardRef<HTMLButtonElement, Props>(function TopBar(
  { user, navOpen, onToggleNav, onAskAi },
  askRef,
) {
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBtn = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = document.activeElement as HTMLElement | null;
        const typing =
          el && (el.matches("input, textarea, select") || el.isContentEditable);
        if (!typing) {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (wasOpen.current && !searchOpen) searchBtn.current?.focus();
    wasOpen.current = searchOpen;
  }, [searchOpen]);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  return (
    <>
      <header className="flex min-h-20 shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2 sm:flex-nowrap sm:gap-3 sm:px-4 md:px-6">
        <button
          type="button"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
          aria-controls="app-sidebar"
          onClick={onToggleNav}
          className="rounded-control border border-border p-2 text-text md:hidden"
        >
          <Icon name="menu" />
        </button>
        <div className="hidden items-center gap-3 sm:flex">
          <span className="text-lg font-bold text-primary">AI UPSC</span>
          <span className="hidden rounded-full border border-border bg-bg px-3 py-1 text-[11px] text-muted lg:inline">
            Demo · UPSC preparation
          </span>
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 sm:flex-nowrap sm:gap-3">
          <SessionBar />
          <button
            ref={searchBtn}
            type="button"
            aria-label="Search"
            aria-haspopup="dialog"
            onClick={() => setSearchOpen(true)}
            className="hidden items-center gap-2 rounded-control border border-border bg-bg px-3 py-2 text-left text-sm text-muted md:flex md:w-64 lg:w-80"
          >
            <Icon name="search" size={16} />
            <span className="min-w-0 flex-1 truncate">
              Search topics, news, notes
            </span>
            <kbd className="text-[11px]">⌘ K</kbd>
          </button>
          <button
            type="button"
            aria-label="Open search"
            onClick={() => setSearchOpen(true)}
            className="rounded-control border border-border p-2 text-text md:hidden"
          >
            <Icon name="search" />
          </button>
          <button
            ref={askRef}
            type="button"
            onClick={() => onAskAi()}
            className="hidden whitespace-nowrap rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-text sm:block"
          >
            Ask AI
          </button>
          <button
            type="button"
            aria-label="Notifications, 3 unread"
            className="relative rounded-control border border-border p-2 text-text"
          >
            <Icon name="bell" />
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-primary-text">
              3
            </span>
          </button>
          <UserMenu user={user} />
        </div>
      </header>
      <SearchPalette
        open={searchOpen}
        onClose={closeSearch}
        onAskAi={onAskAi}
      />
    </>
  );
});
