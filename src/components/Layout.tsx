import React, { useState } from 'react';
import {
  Activity,
  Cpu,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  MonitorPlay,
  Settings,
  Stethoscope,
  UserPlus,
  X,
} from 'lucide-react';

export type AppPage =
  | 'home'
  | 'register'
  | 'token'
  | 'queue'
  | 'login'
  | 'admin'
  | 'reception'
  | 'doctors'
  | 'history'
  | 'sms'
  | 'esp32'
  | 'settings';

export const ADMIN_PAGES: AppPage[] = [
  'admin',
  'reception',
  'doctors',
  'history',
  'sms',
  'esp32',
  'settings',
];

interface PublicShellProps {
  currentPage: AppPage;
  hospitalName: string;
  onNavigate: (page: AppPage) => void;
  isAuthenticated: boolean;
  children: React.ReactNode;
}

export function PublicShell({
  currentPage,
  hospitalName,
  onNavigate,
  isAuthenticated,
  children,
}: PublicShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ page: AppPage; label: string }> = [
    { page: 'home', label: 'Home' },
    { page: 'queue', label: 'Live Queue' },
    { page: 'token', label: 'Track Token' },
    { page: isAuthenticated ? 'admin' : 'login', label: isAuthenticated ? 'Admin Console' : 'Staff Login' },
  ];

  const handleGo = (page: AppPage) => {
    setMobileMenuOpen(false);
    onNavigate(page);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => handleGo('home')}
            className="text-lg font-bold tracking-tight text-blue-950 whitespace-nowrap shrink-0 hover:text-blue-700 transition-colors cursor-pointer"
          >
            {hospitalName || 'MedQueue Hospital'}
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.page}
                type="button"
                onClick={() => handleGo(item.page)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer border-b-2 ${
                  currentPage === item.page
                    ? 'text-blue-700 border-blue-700 font-semibold'
                    : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleGo('register')}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Register Online
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
            {navItems.map((item) => (
              <button
                key={item.page}
                type="button"
                onClick={() => handleGo(item.page)}
                className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                  currentPage === item.page
                    ? 'bg-blue-50 text-blue-800 font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleGo('register')}
              className="block w-full text-center px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg mt-2"
            >
              Register Online
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="bg-white border-t border-slate-200 mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-slate-500">
          <div>
            <p className="font-semibold text-slate-800">{hospitalName || 'MedQueue Hospital System'}</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Outpatient Smart Queue, Automated SMS Alerts &amp; ESP32 Display Integration
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600">
            <button type="button" onClick={() => handleGo('register')} className="hover:text-blue-700 cursor-pointer">
              Online Registration
            </button>
            <button type="button" onClick={() => handleGo('queue')} className="hover:text-blue-700 cursor-pointer">
              Live Queue Board
            </button>
            <button type="button" onClick={() => handleGo('token')} className="hover:text-blue-700 cursor-pointer">
              Token Status
            </button>
            <button
              type="button"
              onClick={() => handleGo(isAuthenticated ? 'admin' : 'login')}
              className="hover:text-blue-700 cursor-pointer"
            >
              Hospital Staff Portal
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

interface AdminShellProps {
  currentPage: AppPage;
  hospitalName: string;
  adminName: string;
  adminEmail: string;
  demoModeActive: boolean;
  sseConnected: boolean;
  onNavigate: (page: AppPage) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const PAGE_TITLES: Record<AppPage, string> = {
  home: 'Home',
  register: 'Online Registration',
  token: 'Live Token Tracker',
  queue: 'Live Patient Queue',
  login: 'Admin Login',
  admin: 'Admin Dashboard',
  reception: 'Hospital Staff Registration',
  doctors: 'Doctor Management',
  history: 'Patient History',
  sms: 'Push (FCM) & Demo SMS',
  esp32: 'ESP32 Hardware Status',
  settings: 'System Settings',
};

export function AdminShell({
  currentPage,
  hospitalName,
  adminName,
  adminEmail,
  demoModeActive,
  sseConnected,
  onNavigate,
  onLogout,
  children,
}: AdminShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const navGroups: Array<{
    title: string;
    items: Array<{ page: AppPage; label: string; icon: React.ComponentType<{ className?: string }> }>;
  }> = [
    {
      title: 'Clinical Operations',
      items: [
        { page: 'admin', label: 'Admin Dashboard', icon: LayoutDashboard },
        { page: 'reception', label: 'Reception Desk', icon: UserPlus },
        { page: 'doctors', label: 'Doctor Management', icon: Stethoscope },
        { page: 'queue', label: 'Public Queue Board', icon: MonitorPlay },
      ],
    },
    {
      title: 'Notifications & IoT',
      items: [
        { page: 'sms', label: 'Push (FCM) & Demo SMS', icon: MessageSquareText },
        { page: 'esp32', label: 'ESP32 Hardware', icon: Cpu },
      ],
    },
    {
      title: 'Records & Configuration',
      items: [
        { page: 'history', label: 'Patient History', icon: History },
        { page: 'settings', label: 'System Settings', icon: Settings },
      ],
    },
  ];

  const handleNav = (page: AppPage) => {
    setSidebarOpen(false);
    onNavigate(page);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
          <button
            type="button"
            onClick={() => handleNav('admin')}
            className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
          >
            <Activity className="w-5 h-5 text-blue-700 shrink-0" />
            <span className="font-bold text-base tracking-tight text-blue-950 truncate">
              {hospitalName || 'MedQueue'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          {navGroups.map((group) => (
            <div key={group.title}>
              <p className="px-3 mb-2 text-xs font-semibold text-slate-400 tracking-wide">
                {group.title}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = currentPage === item.page;
                  return (
                    <button
                      key={item.page}
                      type="button"
                      onClick={() => handleNav(item.page)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-blue-50 text-blue-800 font-semibold'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="text-xs text-slate-600 min-w-0">
            <p className="font-semibold text-slate-900 truncate">{adminName}</p>
            <p className="text-slate-500 truncate">{adminEmail}</p>
          </div>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleNav('home')}
              className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer whitespace-nowrap"
            >
              Patient Website
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">Hospital Console</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{PAGE_TITLES[currentPage]}</h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {demoModeActive && (
              <span className="text-xs font-semibold text-amber-700 whitespace-nowrap">
                Demo Mode Active
              </span>
            )}
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
              <span
                className={`w-2 h-2 rounded-full ${sseConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                aria-hidden="true"
              />
              <span>{sseConnected ? 'Real-Time Sync' : 'Reconnecting'}</span>
            </span>
            <button
              type="button"
              onClick={() => handleNav('reception')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Walk-In Registration
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
