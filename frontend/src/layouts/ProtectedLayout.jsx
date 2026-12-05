import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import TopBar from "../components/layout/TopBar";
import Sidebar from "../components/layout/Sidebar";
import BottomNav from "../components/layout/BottomNav";

export default function ProtectedLayout() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--color-bg)]">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-cadence p-4 pb-24 md:pb-4 lg:overflow-hidden">
          <Suspense fallback={null}>
              <Outlet />
            </Suspense>
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
