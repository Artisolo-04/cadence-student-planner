import { add, dismiss } from "./toast/store";

export function getErrorMessage(err, fallback = "Something went wrong") {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  const data = err.response?.data;
  if (data) {
    if (typeof data === "string" && data.length < 200) return data;
    if (typeof data.error === "string") return data.error;
    if (typeof data.message === "string") return data.message;
  }
  if (err.code === "ERR_NETWORK") return "Can't reach the server. Check your connection.";
  if (err.code === "ECONNABORTED") return "The request timed out. Try again.";
  return err.message || fallback;
}

const resolve = (v, arg) => (typeof v === "function" ? v(arg) : v);

export const notify = {
  success: (msg, opts) => add("success", msg, opts),
  error: (msg, opts) => add("error", msg, opts),
  warning: (msg, opts) => add("warning", msg, opts),
  info: (msg, opts) => add("info", msg, opts),
  loading: (msg, opts) => add("loading", msg, opts),
  dismiss,

  fromError: (err, fallback, opts) =>
    err?.handled ? null : add("error", getErrorMessage(err, fallback), opts),

  // notify.undo("Task completed", () => revert())
  undo: (msg, onUndo, opts = {}) =>
    add("success", msg, {
      duration: 6000,
      ...opts,
      action: { label: "Undo", onClick: onUndo },
    }),

  // notify.promise(api.post(...), { loading: "Saving…", success: "Saved", error: (e) => "..." })
  promise(promise, { loading, success, error, id: customId } = {}) {
    const id = add("loading", loading ?? "Working…", { id: customId });
    promise.then(
      (res) => {
        if (success === null) dismiss(id);
        else add("success", resolve(success, res) ?? "Done", { id });
      },
      (err) => {
        if (err?.handled) {
          dismiss(id);
          return;
        }
        const msg = resolve(error, err) ?? getErrorMessage(err);
        add("error", msg, { id });
      }
    );
    return promise; // still awaitable by the caller
  },
};

export default notify;

// ───────── Notices that must survive a full page reload ─────────
const PENDING_KEY = "cadence_pending_notice";

export function queueNoticeForReload(type, message, description) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ type, message, description }));
  } catch {
    /* storage unavailable: skip */
  }
}

export function showPendingNotices() {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return;
    sessionStorage.removeItem(PENDING_KEY);
    const { type, message, description } = JSON.parse(raw);
    if (notify[type]) notify[type](message, { description, id: "pending-notice" });
  } catch {
    /* ignore corrupted payload */
  }
}
