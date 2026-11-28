import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import { SidebarProvider } from "./context/SidebarContext.jsx";
import { WorkspaceProvider } from "./context/WorkspaceContext.jsx";
import UserScope from "./components/UserScope.jsx";
import Toaster from "./components/ui/Toaster.jsx";
import { notify, showPendingNotices } from "./lib/notify.js";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <UserScope>
          <WorkspaceProvider>
            <SidebarProvider>
              <App />
            </SidebarProvider>
          </WorkspaceProvider>
          </UserScope>
            <Toaster />
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
);

showPendingNotices();
if (import.meta.env.DEV) window.notify = notify;
