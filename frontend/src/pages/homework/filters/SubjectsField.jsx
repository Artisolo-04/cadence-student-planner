import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { CustomScrollbar } from "../../../components/ui/CustomScrollbar";

const SEARCH_THRESHOLD = 8;
const MAX_HEIGHT = 160;
const FADE_SIZE = 20;
const FADE_THRESHOLD = 4;

const mix = (color, pct) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

function chipStyle(color, active) {
  const c = color || "var(--color-primary)";
  return active
    ? {
        borderColor: mix(c, 90),
        background: `linear-gradient(135deg, ${mix(c, 34)}, ${mix(c, 12)})`,
        boxShadow: `inset 0 1px 0 ${mix("#fff", 14)}, 0 0 0 1px ${mix(c, 25)}`,
      }
    : {
        borderColor: mix(c, 40),
        background: `linear-gradient(135deg, ${mix(c, 12)}, ${mix(c, 3)})`,
      };
}

export default function SubjectsField({ subjects, selectedIds, onToggle }) {
  const [search, setSearch] = useState("");
  const [fade, setFade] = useState({ top: false, bottom: false });
  const scrollRef = useRef(null);

  const showSearch = subjects.length > SEARCH_THRESHOLD;
  const needle = search.trim().toLowerCase();
  const visibleSubjects = needle
    ? subjects.filter((s) => s.name.toLowerCase().includes(needle))
    : subjects;

  const updateFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop > FADE_THRESHOLD;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > FADE_THRESHOLD;
    setFade((f) => (f.top === top && f.bottom === bottom ? f : { top, bottom }));
  }, []);

  useLayoutEffect(() => {
    updateFade();
  }, [visibleSubjects.length, updateFade]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(updateFade);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [updateFade, subjects.length]);

  const mask = `linear-gradient(to bottom, transparent 0, #000 ${fade.top ? FADE_SIZE : 0}px, #000 calc(100% - ${fade.bottom ? FADE_SIZE : 0}px), transparent 100%)`;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
        Subjects
      </p>

      {showSearch && (
        <div className="relative">
          <Search
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search subjects..."
            aria-label="Search subjects"
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] py-1.5 pl-8 pr-7 text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-ring)]"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear subject search"
              onClick={() => setSearch("")}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}

      {subjects.length === 0 ? (
        <p className="text-xs text-[var(--color-text-muted)]">No subjects yet.</p>
      ) : visibleSubjects.length === 0 ? (
        <p className="text-xs text-[var(--color-text-muted)]">No subjects found.</p>
      ) : (
        <div className="relative flex">
          <div
            ref={scrollRef}
            onScroll={updateFade}
            style={{ maxHeight: MAX_HEIGHT, maskImage: mask, WebkitMaskImage: mask }}
            className="scrollbar-hidden min-w-0 flex-1 overflow-y-auto"
          >
            <div className="flex flex-wrap gap-1.5 py-1 pr-3">
              {visibleSubjects.map((s) => {
                const active = selectedIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onToggle(s.id)}
                    title={s.name}
                    style={chipStyle(s.color, active)}
                    className={`inline-flex max-w-full items-center rounded-lg border px-2.5 py-1.5 text-xs font-medium backdrop-blur-sm transition-all duration-150 hover:brightness-125 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-ring)] ${
                      active ? "text-[var(--color-text)]" : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                    }`}
                  >
                    <span className="truncate">{s.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <CustomScrollbar scrollRef={scrollRef} />
        </div>
      )}
    </div>
  );
}
