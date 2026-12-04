import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RotateCcw } from "lucide-react";
import DueSelect from "./DueSelect";
import SubjectsField from "./SubjectsField";

const PRIORITY_OPTIONS = [
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];

const STATUS_OPTIONS_FILTER = [
  { value: "todo", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
];

function Section({ title, children }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
        {title}
      </p>
      {children}
    </div>
  );
}

function ToggleChip({ active, label, onClick }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-ring)] ${
        active
          ? "border-[var(--color-primary)]/60 bg-[var(--color-primary)]/15 text-[var(--color-primary)]"
          : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-alt)] hover:text-[var(--color-text)]"
      }`}
    >
      {label}
    </button>
  );
}

export default function FilterDrawer({
  open,
  onClose,
  filters,
  setFilter,
  toggleInList,
  reset,
  activeCount,
  subjects,
  dueCounts,
}) {
  const popRef = useRef(null);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  // Same mount/unmount animation as VaultFilterBar
  useEffect(() => {
    let raf1, raf2;
    if (open) {
      setMounted(true);
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
    } else {
      setVisible(false);
      const timeout = setTimeout(() => setMounted(false), 150);
      return () => clearTimeout(timeout);
    }
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [open]);

  // Outside click + Escape
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (popRef.current?.contains(e.target)) return;
      // the trigger toggles by itself; dropdown menus may be portaled out of the popover
      if (e.target.closest?.('[data-filter-trigger], [role="listbox"], [role="menu"], [role="option"]')) return;
      onClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        onClose();
        document.querySelector("[data-filter-trigger]")?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // Anchor under the Filters button (fixed + portal, so no parent can clip it)
  const [pos, setPos] = useState({ top: 0, right: 16 });
  useEffect(() => {
    if (!mounted) return undefined;
    const update = () => {
      const t = document.querySelector("[data-filter-trigger]");
      if (!t) return;
      const r = t.getBoundingClientRect();
      setPos({ top: r.bottom + 16, right: Math.max(8, window.innerWidth - r.right) });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [mounted]);

  if (!mounted) return null;

  return createPortal(
    <div style={{ top: pos.top, right: pos.right }} className="fixed z-40 w-[calc(100vw-1rem)] max-w-80 sm:w-80">
      <div
        ref={popRef}
        role="dialog"
        aria-label="Homework filters"
        className={`flex max-h-[70dvh] origin-top-right flex-col gap-4 overflow-y-auto scrollbar-cadence rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-lg transition-all duration-150 ease-out ${
          visible ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-95 -translate-y-1"
        }`}
      >
        <div className="flex h-6 items-center justify-between">
          <p className="text-sm font-semibold text-[var(--color-text)]">Filters</p>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text)]"
            >
              <RotateCcw size={12} />
              Reset
            </button>
          )}
        </div>

        <SubjectsField
          subjects={subjects}
          selectedIds={filters.subjectIds}
          onToggle={(id) => toggleInList("subjectIds", id)}
        />

        <Section title="Priority">
          <div className="flex flex-wrap gap-1.5">
            {PRIORITY_OPTIONS.map((p) => (
              <ToggleChip
                key={p.value}
                label={p.label}
                active={filters.priorities.includes(p.value)}
                onClick={() => toggleInList("priorities", p.value)}
              />
            ))}
          </div>
        </Section>

        <Section title="Status">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_OPTIONS_FILTER.map((s) => (
              <ToggleChip
                key={s.value}
                label={s.label}
                active={filters.statuses.includes(s.value)}
                onClick={() => toggleInList("statuses", s.value)}
              />
            ))}
          </div>
        </Section>

        <div className="sm:hidden">
          <Section title="Due date">
            <DueSelect inline value={filters.due} onChange={(v) => setFilter("due", v)} counts={dueCounts} />
          </Section>
        </div>
      </div>
    </div>,
    document.body
  );
}
