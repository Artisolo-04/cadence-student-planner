import axios from "axios";
import { clearUserData } from "./clearUserData";
import { notify, getErrorMessage, queueNoticeForReload } from "./notify";

export const API_ORIGIN = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:4000`;

const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("cadence_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Global handling:
// - 401 (expired token): wipe the session, reload, and show "Session expired" on the login screen.
//   Login/signup are excluded because they return 401 on wrong credentials.
// - Network down / timeout / 403 / 429 / 5xx: toast here.
// - Other 4xx (validation, conflicts): left to each component, which shows them inline.
// Opt out per request with: api.post(url, body, { silent: true })
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isCancel(error)) return Promise.reject(error);

    const cfg = error.config ?? {};
    const url = cfg.url ?? "";
    const status = error.response?.status;
    const isAuthForm = url.includes("/auth/login") || url.includes("/auth/signup");

    if (status === 401 && !isAuthForm && localStorage.getItem("cadence_token")) {
      clearUserData();
      queueNoticeForReload("warning", "Session expired", "Please sign in again to continue.");
      window.location.reload();
      return Promise.reject(error);
    }

    // Mark errors already shown as a global toast, so components don't toast them twice
    if (!cfg.silent && (!error.response || status === 403 || status === 429 || status >= 500)) {
      error.handled = true;
    }

    if (!cfg.silent) {
      if (!error.response) {
        notify.error(getErrorMessage(error), { id: "net-error" });
      } else if (status === 403) {
        notify.error("You don't have access to do that", { id: "http-403" });
      } else if (status === 429) {
        notify.warning("Too many requests", {
          description: "Slow down a little and try again in a moment.",
          id: "http-429",
        });
      } else if (status >= 500) {
        notify.error(getErrorMessage(error, "Server error"), {
          description: "This one is on us. Try again shortly.",
          id: "http-5xx",
        });
      }
    }

    return Promise.reject(error);
  }
);

export default api;
