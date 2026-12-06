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
  UserCog,
  Users,
  Wallet,
  Wifi,
} from 'lucide-react';
import { clearToken, EffectiveMenuPermission } from '../lib/api';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchMyAuth } from '../store/authSlice';
import { fetchRouters } from '../store/routersSlice';

const ICON_MAP: Record<string, React.ReactNode> = {
  Layers: <Layers className="w-4 h-4" />,
  Cable: <Cable className="w-4 h-4" />,
  Network: <Network className="w-4 h-4" />,
  Wallet: <Wallet className="w-4 h-4" />,
  UserCog: <UserCog className="w-4 h-4" />,
  Settings: <Settings className="w-4 h-4" />,
  Tags: <Tags className="w-4 h-4" />,
  BookOpen: <BookOpen className="w-4 h-4" />,
  GitCompareArrows: <GitCompareArrows className="w-4 h-4" />,
  Activity: <Activity className="w-4 h-4" />,
  Users: <Users className="w-4 h-4" />,
  PieChart: <PieChart className="w-4 h-4" />,
  Printer: <Printer className="w-4 h-4" />,
  Ticket: <Ticket className="w-4 h-4" />,
  Wifi: <Wifi className="w-4 h-4" />,
  Shield: <Shield className="w-4 h-4" />,
  ShieldAlert: <ShieldAlert className="w-4 h-4" />,
  BarChart3: <BarChart3 className="w-4 h-4" />,
};

export const Layout: React.FC = () => {
  const { routerId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);
  const authProfile = useAppSelector((s) => s.auth.profile);
  const [idleLeft, setIdleLeft] = useState<number | null>(null);

  useEffect(() => {
    dispatch(fetchRouters());
    dispatch(fetchMyAuth());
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
          {(() => {
            const visibleMenus: EffectiveMenuPermission[] = (authProfile?.permissions || []).filter(
              (m) => m.can_view,
            );
            const renderMenuItem = (m: EffectiveMenuPermission) => {
              const targetPath = m.path_pattern.replace(':routerId', routerId || '');
              return (
                <React.Fragment key={m.code}>
                  {navLink(targetPath, m.name, ICON_MAP[m.icon_name] || <Layers className="w-4 h-4" />)}
                </React.Fragment>
              );
            };

            if (!authProfile) {
              return (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-1 pb-1.5">
                    Manajemen
                  </div>
                  {navLink('/sessions', 'Router Sessions', <Layers className="w-4 h-4" />)}
                  {navLink('/olts', 'OLT Multi-Vendor', <Cable className="w-4 h-4" />)}
                  {navLink('/vlans', 'Monitoring VLAN', <Network className="w-4 h-4" />)}
                  {navLink('/finance', 'Transaksi Keuangan', <Wallet className="w-4 h-4" />)}
                  {navLink('/rbac', 'User, Menu & Role Matrix', <UserCog className="w-4 h-4" />)}
                  {navLink('/settings', 'Admin & Templates', <Settings className="w-4 h-4" />)}
                </>
              );
            }

            const mgmtMenus = visibleMenus.filter((m) => m.group_name === 'Manajemen');
            const masterMenus = visibleMenus.filter((m) => m.group_name === 'Master Data Keuangan');
            const routerMenus = visibleMenus.filter((m) => m.group_name === 'Router');
            const customGroups = Array.from(
              new Set(
                visibleMenus
                  .filter(
                    (m) =>
                      m.group_name !== 'Manajemen' &&
                      m.group_name !== 'Master Data Keuangan' &&
                      m.group_name !== 'Router',
                  )
                  .map((m) => m.group_name),
              ),
            );

            return (
              <>
                {mgmtMenus.length > 0 && (
                  <>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-1 pb-1.5">
                      Manajemen
                    </div>
                    {mgmtMenus.map(renderMenuItem)}
                  </>
                )}
                {masterMenus.length > 0 && (
                  <>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
                      Master Data Keuangan
                    </div>
                    {masterMenus.map(renderMenuItem)}
                  </>
                )}
                {customGroups.map((grp) => (
                  <React.Fragment key={grp}>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
                      {grp}
                    </div>
                    {visibleMenus.filter((m) => m.group_name === grp).map(renderMenuItem)}
                  </React.Fragment>
                ))}
                {routerId && routerMenus.length > 0 && (
                  <>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
                      Router: {currentRouter?.session_name || `#${routerId}`}
                    </div>
                    {routerMenus.map(renderMenuItem)}
                  </>
                )}
              </>
            );
          })()}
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
            {authProfile && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-300 font-medium">{authProfile.full_name || authProfile.username}</span>
                <span className="px-2 py-0.5 rounded-xs bg-sky-950 border border-sky-800 text-sky-300 uppercase font-semibold text-[10px]">
                  {authProfile.role}
                </span>
              </div>
            )}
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
          {(() => {
            if (authProfile && authProfile.role !== 'admin') {
              const allPerms = authProfile.permissions || [];
              const normalizedPath = routerId
                ? location.pathname.replace(`/r/${routerId}`, '/r/:routerId')
                : location.pathname;
              const fullNormalized = `${normalizedPath}${location.search}`;
              const matchedExact = allPerms.filter((m) => m.path_pattern === fullNormalized);
              const matched =
                matchedExact.length > 0
                  ? matchedExact
                  : allPerms.filter((m) => m.path_pattern.split('?')[0] === normalizedPath);
              if (matched.length > 0 && !matched.some((m) => m.can_view)) {
                return (
                  <div className="max-w-lg mx-auto mt-16 p-6 rounded-xs bg-rose-950/50 border border-rose-800 text-rose-200 space-y-2 text-center">
                    <h2 className="text-lg font-bold">Akses Ditolak (403)</h2>
                    <p className="text-xs text-rose-300">
                      Role <strong>{authProfile.role}</strong> tidak memiliki izin untuk membuka halaman ini berdasarkan konfigurasi Role Matrix.
                    </p>
                  </div>
                );
              }
            }
            return <Outlet />;
          })()}
        </main>
      </div>
    </div>
  );
};
