import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  Cable,
  ChevronDown,
  ChevronRight,
  Clock,
  CornerDownRight,
  Cpu,
  CreditCard,
  FileText,
  GitCompareArrows,
  Layers,
  LogOut,
  MessageSquare,
  Network,
  PieChart,
  Printer,
  Router as RouterIcon,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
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
  MessageSquare: <MessageSquare className="w-4 h-4" />,
  CreditCard: <CreditCard className="w-4 h-4" />,
  Building2: <Building2 className="w-4 h-4" />,
};

const MENU_MODULE_MAP: Record<string, string> = {
  r_users: 'hotspot',
  r_profiles: 'hotspot',
  r_quick_print: 'hotspot',
  r_vouchers: 'hotspot',
  r_reports: 'hotspot',
  r_ppp: 'pppoe',
  r_auto_isolir: 'auto_isolir',
  finance: 'finance',
  finance_types: 'finance',
  finance_coa: 'finance',
  finance_mapping: 'finance',
  r_finance: 'finance',
  olts: 'olt',
  r_olts: 'olt',
  vlans: 'vlan',
  r_vlans: 'vlan',
  notifications: 'notifications',
  rbac: 'rbac',
};

export const Layout: React.FC = () => {
  const { routerId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);
  const authProfile = useAppSelector((s) => s.auth.profile);
  const [idleLeft, setIdleLeft] = useState<number | null>(null);
  const [expandedMenus, setExpandedMenus] = useState<Record<number, boolean>>({});

  useEffect(() => {
    dispatch(fetchRouters());
    dispatch(fetchMyAuth());
  }, [dispatch, location.pathname]);

  // Auto-expand any parent menu whose sub-menu matches the current URL
  useEffect(() => {
    const perms = authProfile?.permissions || [];
    if (perms.length === 0) return;
    const normalizedPath = routerId
      ? location.pathname.replace(`/r/${routerId}`, '/r/:routerId')
      : location.pathname;
    const fullNormalized = `${normalizedPath}${location.search}`;
    const activeItem =
      perms.find((m) => m.path_pattern === fullNormalized) ||
      perms.find((m) => m.path_pattern.split('?')[0] === normalizedPath);
    if (activeItem?.parent_id) {
      setExpandedMenus((prev) => ({ ...prev, [activeItem.parent_id!]: true }));
    }
  }, [authProfile, location.pathname, location.search, routerId]);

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
            Multi-Tenant
          </span>
        </div>

        {authProfile?.tenant && (
          <div className="px-4 py-2 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <div className="font-semibold text-slate-200 truncate">{authProfile.tenant.company_name}</div>
              <div className="text-[10px] font-mono text-slate-400 truncate">
                {authProfile.tenant.company_code}
                {authProfile.plan ? ` • ${authProfile.plan.name}` : ''}
              </div>
            </div>
            <span
              className={`shrink-0 px-1.5 py-0.5 rounded-xs text-[9px] font-bold uppercase border ${
                authProfile.tenant.status === 'active'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                  : authProfile.tenant.status === 'suspended'
                    ? 'bg-rose-950 text-rose-300 border-rose-800'
                    : 'bg-amber-950 text-amber-300 border-amber-800'
              }`}
            >
              {authProfile.tenant.status}
            </span>
          </div>
        )}

        <nav className="flex-1 py-3 space-y-0.5 overflow-y-auto">
          {(() => {
            const bypassModuleLock = Boolean(authProfile?.is_platform_admin && authProfile?.tenant?.id === 1);
            const enabledSet = new Set(authProfile?.enabled_modules || []);
            const isMenuInPlan = (code: string) => {
              if (bypassModuleLock || enabledSet.size === 0) return true;
              const reqMod = MENU_MODULE_MAP[code];
              return !reqMod || enabledSet.has(reqMod);
            };
            const visibleMenus: EffectiveMenuPermission[] = (authProfile?.permissions || []).filter(
              (m) => m.can_view && isMenuInPlan(m.code),
            );
            const visibleIds = new Set(visibleMenus.map((m) => m.menu_id));
            const childrenByParent = new Map<number, EffectiveMenuPermission[]>();
            for (const m of visibleMenus) {
              if (m.parent_id && visibleIds.has(m.parent_id)) {
                const list = childrenByParent.get(m.parent_id) || [];
                list.push(m);
                childrenByParent.set(m.parent_id, list);
              }
            }

            const isPathActive = (to: string) => {
              const [toPath, toSearch] = to.split('?');
              return toSearch
                ? location.pathname === toPath &&
                    (location.search === `?${toSearch}` || (!location.search && toSearch === 'tab=types'))
                : location.pathname === toPath;
            };

            const renderMenuNode = (m: EffectiveMenuPermission, depth = 0): React.ReactNode => {
              const targetPath = m.path_pattern.replace(':routerId', routerId || '');
              const kids = childrenByParent.get(m.menu_id) || [];
              const hasKids = kids.length > 0;
              const isOpen = expandedMenus[m.menu_id] ?? false;
              const active = isPathActive(targetPath);

              if (!hasKids) {
                if (depth === 0) {
                  return (
                    <React.Fragment key={m.code}>
                      {navLink(targetPath, m.name, ICON_MAP[m.icon_name] || <Layers className="w-4 h-4" />)}
                    </React.Fragment>
                  );
                }
                return (
                  <Link
                    key={m.code}
                    to={targetPath}
                    style={{ paddingLeft: `${16 + depth * 18}px` }}
                    className={`flex items-center gap-2 w-full pr-4 py-2 text-xs font-medium transition-colors border-l border-slate-800 ${
                      active
                        ? 'bg-sky-600/90 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <CornerDownRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{m.name}</span>
                  </Link>
                );
              }

              return (
                <div key={m.code}>
                  <div
                    style={depth > 0 ? { paddingLeft: `${12 + depth * 14}px` } : undefined}
                    className={`flex items-center justify-between w-full transition-colors ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Link
                      to={targetPath}
                      onClick={() => setExpandedMenus((p) => ({ ...p, [m.menu_id]: true }))}
                      className={`flex items-center gap-2.5 flex-1 py-2.5 text-sm font-medium ${
                        depth === 0 ? 'pl-4' : 'pl-2 text-xs'
                      }`}
                    >
                      {ICON_MAP[m.icon_name] || <Layers className="w-4 h-4" />}
                      <span className="truncate">{m.name}</span>
                    </Link>
                    <button
                      type="button"
                      title={isOpen ? 'Tutup sub-menu' : 'Buka sub-menu'}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setExpandedMenus((prev) => ({ ...prev, [m.menu_id]: !isOpen }));
                      }}
                      className="px-3 py-2.5 text-slate-300 hover:text-white cursor-pointer"
                    >
                      {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                  </div>
                  {isOpen && (
                    <div className="bg-slate-950/40">
                      {kids.map((kid) => renderMenuNode(kid, depth + 1))}
                    </div>
                  )}
                </div>
              );
            };

            const renderGroupRoots = (groupList: EffectiveMenuPermission[]) =>
              groupList
                .filter((m) => !m.parent_id || !visibleIds.has(m.parent_id))
                .map((m) => renderMenuNode(m, 0));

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
                {authProfile?.is_platform_admin && (
                  <>
                    <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400 px-4 pt-1 pb-1.5">
                      Platform SaaS
                    </div>
                    {navLink('/platform/saas', 'Panel Super Admin', <ShieldCheck className="w-4 h-4 text-emerald-400" />)}
                    <div className="my-2 border-t border-slate-800" />
                  </>
                )}
                {mgmtMenus.length > 0 && (
                  <>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-1 pb-1.5">
                      Manajemen
                    </div>
                    {renderGroupRoots(mgmtMenus)}
                  </>
                )}
                {masterMenus.length > 0 && (
                  <>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
                      Master Data Keuangan
                    </div>
                    {renderGroupRoots(masterMenus)}
                  </>
                )}
                {customGroups.map((grp) => (
                  <React.Fragment key={grp}>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
                      {grp}
                    </div>
                    {renderGroupRoots(visibleMenus.filter((m) => m.group_name === grp))}
                  </React.Fragment>
                ))}
                {routerId && routerMenus.length > 0 && (
                  <>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-4 pt-4 pb-1.5">
                      Router: {currentRouter?.session_name || `#${routerId}`}
                    </div>
                    {renderGroupRoots(routerMenus)}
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
            if (authProfile?.is_suspended && location.pathname !== '/subscription' && !location.pathname.startsWith('/platform/')) {
              return (
                <div className="max-w-lg mx-auto mt-16 p-6 rounded-xs bg-rose-950/50 border border-rose-800 text-rose-200 space-y-3 text-center">
                  <h2 className="text-lg font-bold">Langganan Ditangguhkan (Suspended)</h2>
                  <p className="text-xs text-rose-300">
                    Masa aktif atau trial perusahaan <strong>{authProfile.tenant?.company_name}</strong> telah berakhir. Silakan lakukan pembayaran via Transfer Bank atau QRIS untuk mengaktifkan layanan kembali.
                  </p>
                  <Link
                    to="/subscription"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    <CreditCard className="w-4 h-4" /> Buka Halaman Pembayaran Langganan
                  </Link>
                </div>
              );
            }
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
