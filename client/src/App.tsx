import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { Toaster as Sonner } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import './i18n/config';
import './styles/global.css';
import ErrorBoundary from './components/ErrorBoundary';

// Lazy load pages for better performance
const IndexPage = React.lazy(() => import('./pages/Index'));
const SignInPage = React.lazy(() => import('./pages/SignIn'));
const SignUpPage = React.lazy(() => import('./pages/SignUp'));
const ResetPasswordPage = React.lazy(() => import('./pages/ResetPassword'));
const AboutUsPage = React.lazy(() => import('./pages/AboutUs'));
const NotFoundPage = React.lazy(() => import('./pages/NotFound'));
const DashboardPage = React.lazy(() => import('./features/dashboard/pages/DashboardPage'));
const MeetingRoomPage = React.lazy(() => import('./features/meeting/pages/MeetingRoomPage'));

// Create a QueryClient instance
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000, // 5 minutes
    },
  },
});

// Private Route wrapper
const PrivateRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const token = localStorage.getItem('auth-storage');
  const isAuthenticated = token ? JSON.parse(token).state?.token : null;
  
  return isAuthenticated ? children : <Navigate to="/signin" replace />;
};

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter
            future={{
              v7_startTransition: true,
              v7_relativeSplatPath: true,
            }}
          >
            <React.Suspense fallback={<div className="flex items-center justify-center min-h-screen"><div className="animate-pulse text-primary">Loading...</div></div>}>
              <Routes>
                <Route path="/" element={<IndexPage />} />
                <Route path="/signin" element={<SignInPage />} />
                <Route path="/signup" element={<SignUpPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/about" element={<AboutUsPage />} />
                <Route
                  path="/dashboard"
                  element={
                    <PrivateRoute>
                      <DashboardPage />
                    </PrivateRoute>
                  }
                />
                <Route
                  path="/meet/:meetingId"
                  element={
                    <PrivateRoute>
                      <MeetingRoomPage />
                    </PrivateRoute>
                  }
                />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </React.Suspense>
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
