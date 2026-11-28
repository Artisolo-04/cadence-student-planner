import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  CircleCheck,
  CircleX,
  Info,
  LoaderCircle,
  TriangleAlert,
  X,
} from "lucide-react";
import { subscribe, getSnapshot, dismiss } from "../../lib/toast/store";
import "../../styles/toast.css";

const ICONS = {
  success: CircleCheck,
  error: CircleX,
  warning: TriangleAlert,
  info: Info,
  loading: LoaderCircle,
};

function ToastItem({ toast, reduceMotion, ref }) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toast.duration);
  const startedAt = useRef(0);
  const Icon = ICONS[toast.type] ?? Info;
  const timed = Number.isFinite(toast.duration);

  // A refreshed toast (same id, new version) restarts its timer
  useEffect(() => {
    remaining.current = toast.duration;
  }, [toast.version, toast.duration]);

  useEffect(() => {
    if (!timed || paused) return;
    startedAt.current = Date.now();
    const t = setTimeout(() => dismiss(toast.id), Math.max(remaining.current, 0));
    return () => {
      clearTimeout(t);
      remaining.current -= Date.now() - startedAt.current;
    };
  }, [paused, timed, toast.id, toast.version, toast.duration]);

  const isError = toast.type === "error";

  return (
    <motion.li
      ref={ref}
      layout={!reduceMotion}
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.96 }}
      animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, transition: { duration: 0.16 } }}
      transition={{ type: "spring", stiffness: 420, damping: 32, mass: 0.8 }}
      drag="x"
      dragSnapToOrigin
      dragElastic={0.35}
      onDragEnd={(_, info) => {
        if (Math.abs(info.offset.x) > 90 || Math.abs(info.velocity.x) > 500) dismiss(toast.id);
      }}
      className="cad-toast"
      data-type={toast.type}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="cad-toast__icon" aria-hidden="true">
        <Icon size={18} className={toast.type === "loading" ? "cad-toast__spin" : undefined} />
      </span>

      <div className="cad-toast__body">
        <p className="cad-toast__title">{toast.message}</p>
        {toast.description ? <p className="cad-toast__desc">{toast.description}</p> : null}
      </div>

      {toast.action ? (
        <button
          type="button"
          className="cad-toast__action"
          onClick={() => {
            try {
              toast.action.onClick?.();
            } finally {
              dismiss(toast.id);
            }
          }}
        >
          {toast.action.label}
        </button>
      ) : null}

      <button
        type="button"
        className="cad-toast__close"
        aria-label="Dismiss notification"
        onClick={() => dismiss(toast.id)}
      >
        <X size={14} />
      </button>

      {timed ? (
        <span
          key={toast.version}
          className="cad-toast__progress"
          style={{
            animationDuration: `${toast.duration}ms`,
            animationPlayState: paused ? "paused" : "running",
          }}
        />
      ) : null}
    </motion.li>
  );
}

export default function Toaster() {
  const toasts = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const reduceMotion = useReducedMotion();

  if (typeof document === "undefined") return null;

  return createPortal(
    <ol className="cad-toaster" role="region" aria-label="Notifications">
      <AnimatePresence mode="popLayout" initial={false}>
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} reduceMotion={reduceMotion} />
        ))}
      </AnimatePresence>
    </ol>,
    document.body
  );
}
