import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext.jsx';
import { Navbar } from './components/common/Navbar.jsx';
import { ProtectedRoute } from './components/common/ProtectedRoute.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { MatchCentrePage } from './pages/MatchCentrePage.jsx';
import { PredictionsPage, LeaderboardPage, ChatPage } from './pages/FeaturePages.jsx';
import { LoginPage, SignupPage, ProfilePage } from './pages/AuthPages.jsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.jsx';
import { MatchesPage } from './pages/MatchesPage.jsx';
import { GlowingMoons } from './components/common/GlowingMoons.jsx';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen flex flex-col bg-navy-950 text-slate-100">
          <GlowingMoons />
          <Navbar />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/matches" element={<MatchesPage />} />
              <Route path="/matches/:id" element={<MatchCentrePage />} />
              <Route path="/predictions" element={<PredictionsPage />} />
              <Route path="/leaderboard" element={<LeaderboardPage />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/assistant" element={<ChatPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute requireAdmin>
                    <AdminDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
          <footer className="border-t border-navy-800 py-5 px-4 text-center text-xs text-slate-500">
            Krikbuzz Live — Real-Time Cricket Match Centre • Native WebSocket + PostgreSQL + Google Gemini
          </footer>
        </div>
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              background: '#0f1729',
              color: '#f1f5f9',
              border: '1px solid #26385e',
              fontSize: '13px',
            },
          }}
        />
      </BrowserRouter>
    </AuthProvider>
  );
}
