import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  Cable,
  Clock,
  Cpu,
  FileText,
  GitCompareArrows,
  Layers,
  LogOut,
  Network,
  PieChart,
  Printer,
  Router as RouterIcon,
  Settings,
  Shield,
  ShieldAlert,
  Tags,
  Ticket,
  Users,
  Wallet,
  Wifi,
} from 'lucide-react';
import { api, clearToken } from '../lib/api';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchRouters } from '../store/routersSlice';

export const Layout: React.FC = () => {
  const { routerId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);
  const [idleLeft, setIdleLeft] = useState<number | null>(null);

  useEffect(() => {
    dispatch(fetchRouters());
  }, [dispatch, location.pathname]);

  const currentRouter = routers.find((r) => String(r.id) === routerId);

  // Idle timeout tracking matching Mikhmon v3 auto-logout
  useEffect(() => {
    const mins = currentRouter?.idle_timeout_min ?? 10;
    if (mins <= 0) {
      setIdleLeft(null);
      return;
    }
    let seconds = mins * 60;
    setIdleLeft(seconds);

    const reset = () => {
      seconds = mins * 60;
    };
    window.addEventListener('mousemove', reset);
    window.addEventListener('keydown', reset);

    const timer = window.setInterval(() => {
      seconds -= 1;
      setIdleLeft(seconds);
      if (seconds <= 0) {
        clearToken();
        navigate('/login');
      }
    }, 1000);

    return () => {
      window.removeEventListener('mousemove', reset);
      window.removeEventListener('keydown', reset);
      clearInterval(timer);
    };
  }, [currentRouter?.idle_timeout_min, navigate]);

  const handleLogout = () => {
    clearToken();
    navigate('/login');
  };

  const navLink = (to: string, label: string, icon: React.ReactNode) => {
    const [toPath, toSearch] = to.split('?');
    const active = toSearch
      ? location.pathname === toPath &&
        (location.search === `?${toSearch}` || (!location.search && toSearch === 'tab=types'))
      : location.pathname === toPath;
    return (
      <Link
        to={to}
        className={`flex items-center gap-2.5 w-full px-4 py-2.5 rounded-none text-sm font-medium transition-colors ${
          active
            ? 'bg-sky-600 text-white'
            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        }`}
      >
        {icon}
        <span>{label}</span>
      </Link>
    );
  };

  const fmtCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-800 bg-slate-900 flex flex-col no-print">
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
          <Link to="/sessions" className="flex items-center gap-2 font-bold text-lg tracking-tight text-sky-400">
            <RouterIcon className="w-5 h-5" />
            <span>ManagISP</span>
          </Link>
          <span className="text-[10px] px-1.5 py-0.5 rounded-xs bg-sky-950 text-sky-300 border border-sky-800">
            Rust + React
          </span>
        </div>

        <nav className="flex-1 py-3 space-y-0.5 overflow-y-auto">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-1 pb-1.5">
            Manajemen
          </div>
          {navLink('/sessions', 'Router Sessions', <Layers className="w-4 h-4" />)}
          {navLink('/olts', 'OLT Multi-Vendor', <Cable className="w-4 h-4" />)}
          {navLink('/vlans', 'Monitoring VLAN', <Network className="w-4 h-4" />)}
          {navLink('/finance', 'Transaksi Keuangan', <Wallet className="w-4 h-4" />)}
          {navLink('/settings', 'Admin & Templates', <Settings className="w-4 h-4" />)}

          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
            Master Data Keuangan
          </div>
          {navLink('/finance/master?tab=types', 'Jenis Transaksi', <Tags className="w-4 h-4" />)}
          {navLink('/finance/master?tab=coa', 'Master COA (Akun)', <BookOpen className="w-4 h-4" />)}
          {navLink('/finance/master?tab=mapping', 'Mapping Transaksi & COA', <GitCompareArrows className="w-4 h-4" />)}

          {routerId && (
            <>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
                Router: {currentRouter?.session_name || `#${routerId}`}
              </div>
              {navLink(`/r/${routerId}/dashboard`, 'Dashboard', <Activity className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/users`, 'Hotspot Users', <Users className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/profiles`, 'User Profiles', <PieChart className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/quick-print`, 'Quick Print', <Printer className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/vouchers`, 'Voucher Batches', <Ticket className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/active`, 'Active / Hosts / IP', <Wifi className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/ppp`, 'PPP (Secret & Active)', <Shield className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/olts`, 'OLT & Monitoring ONU', <Cable className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/vlans`, 'Monitoring VLAN', <Network className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/auto-isolir`, 'Auto Isolir PPPoE', <ShieldAlert className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/finance`, 'Keuangan & Tunggakan', <Wallet className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/network`, 'DHCP, Traffic & Sys', <Network className="w-4 h-4" />)}
              {navLink(`/r/${routerId}/reports`, 'Sales Report', <BarChart3 className="w-4 h-4" />)}
            </>
          )}
        </nav>

        <div className="p-3 border-t border-slate-800 text-xs text-slate-500 flex items-center justify-between">
          <span className="flex items-center gap-1">
            <Cpu className="w-3.5 h-3.5" /> Loco.rs + WS
          </span>
          <Link to="/status-check" className="hover:text-sky-400 flex items-center gap-1">
            <FileText className="w-3.5 h-3.5" /> Status Publik
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-slate-800 bg-slate-900/70 backdrop-blur px-6 flex items-center justify-between no-print">
          <div className="flex items-center gap-3">
            {routers.length > 0 && (
              <select
                value={routerId || ''}
                onChange={(e) => {
                  if (e.target.value) navigate(`/r/${e.target.value}/dashboard`);
                }}
                className="bg-slate-800 border border-slate-700 rounded-xs px-3 py-1.5 text-sm text-slate-200"
              >
                <option value="">-- Pilih Router --</option>
                {routers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.hotspot_name} ({r.session_name})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-4 text-sm">
            {idleLeft !== null && (
              <span className="flex items-center gap-1.5 text-slate-400" title="Auto Logout Idle Timer">
                <Clock className="w-4 h-4" />
                {fmtCountdown(idleLeft)}
              </span>
            )}
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-rose-900/60 text-slate-200 hover:text-rose-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Logout
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
