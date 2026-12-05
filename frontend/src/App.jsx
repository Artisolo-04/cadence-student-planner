import { lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ProfileSetup from "./pages/ProfileSetup";
const DashboardPage = lazy(() => import("./pages/dashboard/DashboardPage"));
const TimetablePage = lazy(() => import("./pages/timetable/TimetablePage"));
const AnalyticsPage = lazy(() => import("./pages/analytics/AnalyticsPage"));
const SubjectsPage = lazy(() => import("./pages/subjects/SubjectsPage"));
const HomeworkPage = lazy(() => import("./pages/homework/HomeworkPage"));
const SettingsPage = lazy(() => import("./pages/settings/SettingsPage"));
const VaultPage = lazy(() => import("./pages/vault/VaultPage"));
import ProtectedRoute from "./components/ProtectedRoute";
import ProtectedLayout from "./layouts/ProtectedLayout";
import ShellSkeleton from "./components/layout/ShellSkeleton";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route
        path="/onboarding/profile"
        element={
          <ProtectedRoute>
            <ProfileSetup />
          </ProtectedRoute>
        }
      />
      <Route
        element={
          <ProtectedRoute fallback={<ShellSkeleton />}>
            <ProtectedLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<DashboardPage />} />
        <Route path="/timetable" element={<TimetablePage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/subjects" element={<SubjectsPage />} />
        <Route path="/vault" element={<VaultPage />} />
        <Route path="/homework" element={<HomeworkPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
