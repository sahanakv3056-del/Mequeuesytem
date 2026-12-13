import { useCallback, useEffect, useRef, useState } from 'react';
import { ADMIN_PAGES, AdminShell, PublicShell, type AppPage } from './components/Layout';
import {
  hospitalApi,
  setSessionExpiredHandler,
  type AdminDashboardResponse,
  type PublicOverviewResponse,
} from './lib/api';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { DoctorManagementPage } from './pages/DoctorManagementPage';
import { Esp32HardwarePage } from './pages/Esp32HardwarePage';
import { HomePage } from './pages/HomePage';
import { HospitalReceptionPage } from './pages/HospitalReceptionPage';
import { LiveQueuePage } from './pages/LiveQueuePage';
import { PatientHistoryPage } from './pages/PatientHistoryPage';
import { PatientRegistrationPage } from './pages/PatientRegistrationPage';
import { SmsNotificationHistoryPage } from './pages/SmsNotificationHistoryPage';
import { SystemSettingsPage } from './pages/SystemSettingsPage';
import { TokenConfirmationPage } from './pages/TokenConfirmationPage';
import type { AuthStatusResponse } from './types/hospital';

const SESSION_REFRESH_INTERVAL_MS = 30 * 60 * 1000; // Refresh active session every 30 minutes

function readInitialTokenQuery(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token')?.trim();
  return token ? token : null;
}

export default function App() {
  const initialQueryToken = readInitialTokenQuery();
  const [currentPage, setCurrentPage] = useState<AppPage>(initialQueryToken ? 'token' : 'home');
  const [preselectedDoctorId, setPreselectedDoctorId] = useState<string | undefined>(undefined);
  const [activeTokenLookup, setActiveTokenLookup] = useState<string | null>(initialQueryToken);

  // Admin/staff auth token held strictly in React memory (never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const [adminUser, setAdminUser] = useState<{ name: string; email: string; role: string } | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [publicOverview, setPublicOverview] = useState<PublicOverviewResponse | null>(null);
  const [publicLoading, setPublicLoading] = useState<boolean>(true);
  const [adminData, setAdminData] = useState<AdminDashboardResponse | null>(null);

  const [sseConnected, setSseConnected] = useState<boolean>(false);
  const [realtimeVersion, setRealtimeVersion] = useState<number>(0);

  const loadPublicOverview = useCallback(async () => {
    try {
      const data = await hospitalApi.getPublicOverview();
      setPublicOverview(data);
    } catch (err) {
      console.error('Failed to load public overview:', err);
    } finally {
      setPublicLoading(false);
    }
  }, []);

  const loadAuthStatus = useCallback(async (token?: string | null) => {
    try {
      const status = await hospitalApi.getAuthStatus(token);
      setAuthStatus(status);
      if (status.authenticated && status.admin) {
        setAdminUser(status.admin);
      }
      return status;
    } catch (err) {
      console.error('Failed to check auth status:', err);
      return null;
    }
  }, []);

  const handleSessionExpired = useCallback(
    (message: string) => {
      if (!authTokenRef.current) return;
      authTokenRef.current = null;
      setAuthToken(null);
      setAdminUser(null);
      setAdminData(null);
      setSessionNotice(message || 'Your session has expired. Please sign in again.');
      setCurrentPage('login');
      void loadAuthStatus(null);
    },
    [loadAuthStatus],
  );

  // Register global 401 session expiration handler for all authenticated API calls
  useEffect(() => {
    setSessionExpiredHandler(handleSessionExpired);
    return () => {
      setSessionExpiredHandler(null);
    };
  }, [handleSessionExpired]);

  const loadAdminDashboard = useCallback(async (token: string) => {
    try {
      const data = await hospitalApi.getAdminDashboard(token);
      if (authTokenRef.current === token) {
        setAdminData(data);
      }
    } catch (err) {
      console.error('Failed to load admin dashboard:', err);
    }
  }, []);

  // Initial load
  useEffect(() => {
    void loadPublicOverview();
    void loadAuthStatus(null);
  }, [loadPublicOverview, loadAuthStatus]);

  // Keep active staff/admin sessions fresh with sliding token renewal
  useEffect(() => {
    if (!authToken) return;
    const timer = window.setInterval(() => {
      const currentToken = authTokenRef.current;
      if (!currentToken) return;
      void hospitalApi
        .refreshSession(currentToken)
        .then((res) => {
          if (authTokenRef.current === currentToken) {
            authTokenRef.current = res.token;
            setAuthToken(res.token);
            setAdminUser(res.admin);
          }
        })
        .catch(() => {
          // 401 is handled automatically by setSessionExpiredHandler
        });
    }, SESSION_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [authToken]);

  // Real-time Server-Sent Events subscription (kept stable across token refreshes via ref)
  useEffect(() => {
    const source = new EventSource('/api/events');

    const handleChange = () => {
      setRealtimeVersion((v) => v + 1);
      void loadPublicOverview();
      const currentToken = authTokenRef.current;
      if (currentToken) {
        void loadAdminDashboard(currentToken);
      }
    };

    const handleConnected = () => {
      setSseConnected(true);
      const currentToken = authTokenRef.current;
      if (currentToken) {
        // Verify active session on SSE reconnect (e.g. if server restarted)
        void hospitalApi.getAuthStatus(currentToken).then((status) => {
          if (authTokenRef.current === currentToken && !status.authenticated) {
            const msg =
              status.sessionErrorCode === 'SESSION_EXPIRED'
                ? 'Your session has expired. Please sign in again.'
                : 'Your session is no longer valid (the server may have restarted). Please sign in again.';
            handleSessionExpired(msg);
          }
        }).catch(() => {
          // Ignore transient network errors during reconnect
        });
      }
    };

    source.onopen = () => setSseConnected(true);
    source.onerror = () => setSseConnected(false);

    source.addEventListener('connected', handleConnected);
    source.addEventListener('queue_updated', handleChange);
    source.addEventListener('doctors_updated', handleChange);
    source.addEventListener('sms_updated', handleChange);
    source.addEventListener('esp32_updated', handleChange);
    source.addEventListener('settings_updated', handleChange);

    return () => {
      source.close();
    };
  }, [loadPublicOverview, loadAdminDashboard, handleSessionExpired]);

  const handleNavigate = (page: AppPage) => {
    if (ADMIN_PAGES.includes(page) && !authTokenRef.current) {
      setSessionNotice('Please sign in with your hospital administrator or reception staff credentials.');
      setCurrentPage('login');
      return;
    }
    setCurrentPage(page);
    if (ADMIN_PAGES.includes(page) && authTokenRef.current && !adminData) {
      void loadAdminDashboard(authTokenRef.current);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAuthenticated = (token: string, admin: { name: string; email: string; role: string }) => {
    authTokenRef.current = token;
    setSessionNotice(null);
    setAuthToken(token);
    setAdminUser(admin);
    setAuthStatus({
      requiresSetup: false,
      envPasscodeActive: authStatus?.envPasscodeActive ?? false,
      staffPasscodeActive: authStatus?.staffPasscodeActive ?? false,
      demoModeActive: authStatus?.demoModeActive ?? true,
      demoPreviewAllowed: authStatus?.demoPreviewAllowed ?? true,
      authenticated: true,
      admin,
    });
    void loadAdminDashboard(token);
    setCurrentPage(admin.role === 'staff' ? 'reception' : 'admin');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = () => {
    authTokenRef.current = null;
    setSessionNotice(null);
    setAuthToken(null);
    setAdminUser(null);
    setAdminData(null);
    setCurrentPage('home');
    void loadAuthStatus(null);
  };

  const handleRefreshAll = async () => {
    await loadPublicOverview();
    const currentToken = authTokenRef.current;
    if (currentToken) {
      await loadAdminDashboard(currentToken);
    }
  };

  const hospitalName =
    adminData?.settings.hospitalName || publicOverview?.settings.hospitalName || 'MedQueue Hospital';

  const isAdminView = ADMIN_PAGES.includes(currentPage) && Boolean(authToken && adminUser);

  if (isAdminView && authToken && adminUser) {
    return (
      <AdminShell
        currentPage={currentPage}
        hospitalName={hospitalName}
        adminName={adminUser.name}
        adminEmail={adminUser.email}
        demoModeActive={Boolean(adminData?.settings.demoModeActive)}
        sseConnected={sseConnected}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      >
        {currentPage === 'admin' && (
          <AdminDashboardPage
            authToken={authToken}
            data={adminData}
            onRefresh={handleRefreshAll}
            onNavigate={handleNavigate}
          />
        )}
        {currentPage === 'reception' && (
          <HospitalReceptionPage
            authToken={authToken}
            data={adminData}
            onRefresh={handleRefreshAll}
          />
        )}
        {currentPage === 'doctors' && (
          <DoctorManagementPage
            authToken={authToken}
            data={adminData}
            onRefresh={handleRefreshAll}
          />
        )}
        {currentPage === 'history' && (
          <PatientHistoryPage
            authToken={authToken}
            data={adminData}
            realtimeVersion={realtimeVersion}
          />
        )}
        {currentPage === 'sms' && (
          <SmsNotificationHistoryPage
            authToken={authToken}
            data={adminData}
            onRefresh={handleRefreshAll}
          />
        )}
        {currentPage === 'esp32' && (
          <Esp32HardwarePage
            authToken={authToken}
            data={adminData}
            onRefresh={handleRefreshAll}
          />
        )}
        {currentPage === 'settings' && (
          <SystemSettingsPage
            authToken={authToken}
            data={adminData}
            onRefresh={handleRefreshAll}
          />
        )}
      </AdminShell>
    );
  }

  return (
    <PublicShell
      currentPage={currentPage}
      hospitalName={hospitalName}
      onNavigate={handleNavigate}
      isAuthenticated={Boolean(authToken)}
    >
      {currentPage === 'home' && (
        <HomePage
          overview={publicOverview}
          loading={publicLoading}
          isAuthenticated={Boolean(authToken)}
          onNavigate={handleNavigate}
          onSelectDoctorForRegistration={(docId) => {
            setPreselectedDoctorId(docId);
            handleNavigate('register');
          }}
        />
      )}

      {currentPage === 'register' && (
        <PatientRegistrationPage
          overview={publicOverview}
          preselectedDoctorId={preselectedDoctorId}
          onRegistered={(res) => {
            setActiveTokenLookup(res.token.tokenNumber);
            void loadPublicOverview();
            setCurrentPage('token');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {currentPage === 'token' && (
        <TokenConfirmationPage
          initialTokenLookup={activeTokenLookup}
          realtimeVersion={realtimeVersion}
          onNavigate={handleNavigate}
        />
      )}

      {currentPage === 'queue' && (
        <LiveQueuePage
          overview={publicOverview}
          sseConnected={sseConnected}
          onNavigate={handleNavigate}
          onTrackToken={(tokenNumber) => {
            setActiveTokenLookup(tokenNumber);
            handleNavigate('token');
          }}
        />
      )}

      {currentPage === 'login' && (
        <AdminLoginPage
          authStatus={authStatus}
          sessionNotice={sessionNotice}
          onDismissSessionNotice={() => setSessionNotice(null)}
          onAuthenticated={handleAuthenticated}
        />
      )}
    </PublicShell>
  );
}
