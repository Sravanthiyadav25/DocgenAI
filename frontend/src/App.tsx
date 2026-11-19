import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import PageTransition from "./components/PageTransition";
import ProtectedRoute from "./components/ProtectedRoute";
import AnalyticsPage from "./pages/AnalyticsPage";
import CustomDocumentPage from "./pages/CustomDocumentPage";
import DashboardPage from "./pages/DashboardPage";
import DocumentTypesPage from "./pages/DocumentTypesPage";
import DocumentsPage from "./pages/DocumentsPage";
import DocumentViewerPage from "./pages/DocumentViewerPage";
import GenerateDocumentPage from "./pages/GenerateDocumentPage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import ReviewQueuePage from "./pages/ReviewQueuePage";
import ScanPage from "./pages/ScanPage";
import SettingsPage from "./pages/SettingsPage";
import VersionHistoryPage from "./pages/VersionHistoryPage";

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PageTransition>
            <LoginPage />
          </PageTransition>
        }
      />
      <Route
        path="/register"
        element={
          <PageTransition>
            <RegisterPage />
          </PageTransition>
        }
      />
      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<DashboardPage />} />
        <Route path="/document-types" element={<DocumentTypesPage />} />
        <Route path="/document-types/:id/generate" element={<GenerateDocumentPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/documents/custom" element={<CustomDocumentPage />} />
        <Route path="/documents/:id" element={<DocumentViewerPage />} />
        <Route path="/documents/:id/versions" element={<VersionHistoryPage />} />
        <Route path="/scan" element={<ScanPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route
          path="/admin/review-queue"
          element={
            <ProtectedRoute adminOnly>
              <ReviewQueuePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/analytics"
          element={
            <ProtectedRoute adminOnly>
              <AnalyticsPage />
            </ProtectedRoute>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}