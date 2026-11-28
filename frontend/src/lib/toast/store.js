let toasts = [];
let counter = 0;
const listeners = new Set();

const MAX_VISIBLE = 4;
const DEFAULT_DURATION = {
  success: 3500,
  info: 4000,
  warning: 5000,
  error: 6000,
  loading: Infinity,
};

const emit = () => listeners.forEach((l) => l());

export const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const getSnapshot = () => toasts;

export function add(type, message, opts = {}) {
  // Same type + same message already on screen -> refresh it instead of stacking spam
  const dup = !opts.id && toasts.find((t) => t.type === type && t.message === message);
  const id = opts.id ?? dup?.id ?? `t${++counter}`;
  const existing = toasts.find((t) => t.id === id);

  const toast = {
    id,
    type,
    message,
    description: opts.description,
    action: opts.action,
    duration: opts.duration ?? DEFAULT_DURATION[type],
    version: (existing?.version ?? 0) + 1,
  };

  toasts = existing
    ? toasts.map((t) => (t.id === id ? toast : t))
    : [...toasts, toast].slice(-MAX_VISIBLE);

  emit();
  return id;
}

export function dismiss(id) {
  toasts = id === undefined ? [] : toasts.filter((t) => t.id !== id);
  emit();
}
