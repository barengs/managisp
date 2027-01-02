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
  History,
  Layers,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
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
  UserPlus,
  Users,
  Wallet,
  Wifi,
  X,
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
  UserPlus: <UserPlus className="w-4 h-4" />,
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
  History: <History className="w-4 h-4" />,
  MapPin: <MapPin className="w-4 h-4" />,
  Building2: <Building2 className="w-4 h-4" />,
};

const MENU_MODULE_MAP: Record<string, string> = {
  r_users: 'hotspot',
  r_profiles: 'hotspot',
  r_quick_print: 'hotspot',
  r_vouchers: 'hotspot',
  r_reports: 'hotspot',
  r_ppp: 'pppoe',
  registrations: 'pppoe',
  payroll: 'finance',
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
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeRouterId, setActiveRouterId] = useState<string>(() => {
    try {
      return localStorage.getItem('managisp_active_router_id') || '';
    } catch {
      return '';
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('managisp_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('managisp_sidebar_collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Close mobile drawer when route changes
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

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

  // Keep active router session persisted across global menus (e.g. /finance, /olts, /rbac)
  useEffect(() => {
    if (routerId) {
      setActiveRouterId(routerId);
      try {
        localStorage.setItem('managisp_active_router_id', routerId);
      } catch {
        // ignore storage errors
      }
      return;
    }
    if (routers.length === 0) return;
    const stillExists = activeRouterId && routers.some((r) => String(r.id) === activeRouterId);
    if (!stillExists) {
      const fallbackId = String(routers[0].id);
      setActiveRouterId(fallbackId);
      try {
        localStorage.setItem('managisp_active_router_id', fallbackId);
      } catch {
        // ignore storage errors
      }
    }
  }, [routerId, routers, activeRouterId]);

  const effectiveRouterId = routerId || (routers.some((r) => String(r.id) === activeRouterId) ? activeRouterId : routers[0] ? String(routers[0].id) : '');

  const currentRouter = routers.find((r) => String(r.id) === effectiveRouterId);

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
        navigate('/', { replace: true });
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
    navigate('/', { replace: true });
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
        title={label}
        onClick={() => setMobileOpen(false)}
        className={`flex items-center w-full py-2.5 rounded-none text-sm font-medium transition-colors ${
          sidebarCollapsed ? 'lg:justify-center lg:px-0 px-4 gap-2.5' : 'px-4 gap-2.5'
        } ${
          active
            ? 'bg-sky-600 text-white'
            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        }`}
      >
        <span className="shrink-0">{icon}</span>
        <span className={`truncate ${sidebarCollapsed ? 'lg:hidden' : ''}`}>{label}</span>
      </Link>
    );
  };

  const renderGroupHeader = (label: string, extraClass = 'text-slate-500 pt-4') => (
    <>
      <div
        className={`text-xs font-semibold uppercase tracking-wider px-4 pb-1.5 truncate ${extraClass} ${
          sidebarCollapsed ? 'lg:hidden' : ''
        }`}
      >
        {label}
      </div>
      {sidebarCollapsed && (
        <div className="hidden lg:block my-2 mx-3 border-t border-slate-800/80" title={label} />
      )}
    </>
  );

  const fmtCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100 relative overflow-x-hidden">
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-[1px] lg:hidden no-print"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 lg:static shrink-0 border-r border-slate-800 bg-slate-900 flex flex-col transition-all duration-200 ease-in-out no-print ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${sidebarCollapsed ? 'w-64 lg:w-16' : 'w-64'}`}
      >
        <div
          className={`h-14 flex items-center border-b border-slate-800 ${
            sidebarCollapsed ? 'px-4 lg:px-0 justify-between lg:justify-center' : 'px-4 justify-between'
          }`}
        >
          <Link
            to="/sessions"
            title="SabaLink"
            className="flex items-center gap-2 font-bold text-lg tracking-tight text-sky-400"
          >
            <RouterIcon className="w-5 h-5 shrink-0" />
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>SabaLink</span>
          </Link>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-xs bg-sky-950 text-sky-300 border border-sky-800 hidden sm:inline-block ${
              sidebarCollapsed ? 'lg:hidden' : ''
            }`}
          >
            Multi-Tenant
          </span>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Tutup menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {authProfile?.tenant && (
          <div
            className={`px-4 py-2 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2 text-xs ${
              sidebarCollapsed ? 'lg:hidden' : ''
            }`}
          >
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
              const targetPath = m.path_pattern.replace(':routerId', effectiveRouterId || '');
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
                    style={depth > 0 && !sidebarCollapsed ? { paddingLeft: `${12 + depth * 14}px` } : undefined}
                    className={`flex items-center justify-between w-full transition-colors ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Link
                      to={targetPath}
                      title={m.name}
                      onClick={() => {
                        setExpandedMenus((p) => ({ ...p, [m.menu_id]: true }));
                        setMobileOpen(false);
                      }}
                      className={`flex items-center flex-1 py-2.5 text-sm font-medium ${
                        sidebarCollapsed
                          ? 'lg:justify-center lg:px-0 pl-4 gap-2.5'
                          : depth === 0
                            ? 'pl-4 gap-2.5'
                            : 'pl-2 gap-2.5 text-xs'
                      }`}
                    >
                      <span className="shrink-0">
                        {ICON_MAP[m.icon_name] || <Layers className="w-4 h-4" />}
                      </span>
                      <span className={`truncate ${sidebarCollapsed ? 'lg:hidden' : ''}`}>{m.name}</span>
                    </Link>
                    <button
                      type="button"
                      title={isOpen ? 'Tutup sub-menu' : 'Buka sub-menu'}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setExpandedMenus((prev) => ({ ...prev, [m.menu_id]: !isOpen }));
                      }}
                      className={`px-3 py-2.5 text-slate-300 hover:text-white cursor-pointer ${
                        sidebarCollapsed ? 'lg:hidden' : ''
                      }`}
                    >
                      {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                  </div>
                  {isOpen && (
                    <div className={`bg-slate-950/40 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                      {kids.map((kid) => renderMenuNode(kid, depth + 1))}
                    </div>
                  )}
                </div>
              );
            };

            const renderGroupRoots = (groupList: EffectiveMenuPermission[]) => {
              const groupIds = new Set(groupList.map((m) => m.menu_id));
              return groupList
                .filter((m) => !m.parent_id || !groupIds.has(m.parent_id))
                .map((m) => renderMenuNode(m, 0));
            };

            if (!authProfile) {
              return (
                <>
                  {renderGroupHeader('Manajemen', 'text-slate-500 pt-1')}
                  {navLink('/sessions', 'Router Sessions', <Layers className="w-4 h-4" />)}
                  {navLink('/olts', 'OLT Multi-Vendor', <Cable className="w-4 h-4" />)}
                  {navLink('/vlans', 'Monitoring VLAN', <Network className="w-4 h-4" />)}
                  {navLink('/registrations', 'Pendaftaran Baru', <UserPlus className="w-4 h-4" />)}
                  {navLink('/finance', 'Transaksi Keuangan', <Wallet className="w-4 h-4" />)}
                  {navLink('/finance/reports', 'Laporan Keuangan', <BarChart3 className="w-4 h-4" />)}
                  {navLink('/payroll', 'Penggajian', <Users className="w-4 h-4" />)}
                  {navLink('/printers', 'Manajemen Printer', <Printer className="w-4 h-4" />)}
                  {navLink('/rbac', 'User, Menu & Role Matrix', <UserCog className="w-4 h-4" />)}
                  {navLink('/settings', 'Admin & Templates', <Settings className="w-4 h-4" />)}
                </>
              );
            }

            // Build dynamic ordered groups directly from backend metadata (app_menu_groups)
            type SidebarGroup = {
              key: string;
              name: string;
              scope: string;
              sortOrder: number;
              isCollapsible: boolean;
              menus: EffectiveMenuPermission[];
            };
            const groupMap = new Map<string, SidebarGroup>();
            for (const m of visibleMenus) {
              const requiresRouter = m.path_pattern.includes(':routerId');
              if (requiresRouter && !effectiveRouterId) continue;

              const gScope = m.group_scope || (m.group_name === 'Router' ? 'router' : 'global');
              if (gScope === 'router' && !effectiveRouterId) continue;

              const key = m.group_id != null ? `gid:${m.group_id}` : `gname:${m.group_name}`;
              let bucket = groupMap.get(key);
              if (!bucket) {
                bucket = {
                  key,
                  name: m.group_name,
                  scope: gScope,
                  sortOrder: m.group_sort_order ?? 999,
                  isCollapsible: Boolean(m.group_is_collapsible),
                  menus: [],
                };
                groupMap.set(key, bucket);
              }
              bucket.menus.push(m);
            }

            const orderedGroups = Array.from(groupMap.values())
              .filter((g) => g.menus.length > 0)
              .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

            const activeRouterLabel = currentRouter?.session_name || (effectiveRouterId ? `#${effectiveRouterId}` : '');
            const formatGroupTitle = (g: SidebarGroup) => {
              if (g.name.includes('{router}')) {
                return g.name.replace(/\{router\}/g, activeRouterLabel).trim();
              }
              if (g.scope === 'router' && activeRouterLabel) {
                return `${g.name}: ${activeRouterLabel}`;
              }
              return g.name;
            };

            return (
              <>
                {authProfile?.is_platform_admin && (
                  <>
                    {renderGroupHeader('Platform SaaS', 'text-emerald-400 pt-1')}
                    {navLink('/platform/saas', 'Panel Super Admin', <ShieldCheck className="w-4 h-4 text-emerald-400" />)}
                    <div className="my-2 border-t border-slate-800" />
                  </>
                )}
                {orderedGroups.map((grp, idx) => {
                  const title = formatGroupTitle(grp);
                  const isCollapsed = grp.isCollapsible && Boolean(collapsedGroups[grp.key]);
                  const topPad = idx === 0 && !authProfile?.is_platform_admin ? 'text-slate-500 pt-1' : 'text-slate-500 pt-4';
                  return (
                    <React.Fragment key={grp.key}>
                      {grp.isCollapsible ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedGroups((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))
                            }
                            className={`w-full flex items-center justify-between text-xs font-semibold uppercase tracking-wider px-4 pb-1.5 hover:text-slate-300 cursor-pointer ${topPad} ${
                              sidebarCollapsed ? 'lg:hidden' : ''
                            }`}
                          >
                            <span className="truncate">{title}</span>
                            {isCollapsed ? (
                              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                            )}
                          </button>
                          {sidebarCollapsed && (
                            <div className="hidden lg:block my-2 mx-3 border-t border-slate-800/80" title={title} />
                          )}
                        </>
                      ) : (
                        renderGroupHeader(title, topPad)
                      )}
                      {(!isCollapsed || sidebarCollapsed) && renderGroupRoots(grp.menus)}
                    </React.Fragment>
                  );
                })}
                {!visibleMenus.some((m) => m.code === 'payroll') && (
                  <>
                    {renderGroupHeader('Akun Saya', 'text-slate-500 pt-4')}
                    {navLink('/payroll?tab=my_slips', 'Slip Gaji Saya', <FileText className="w-4 h-4" />)}
                  </>
                )}
              </>
            );
          })()}
        </nav>

        <div
          className={`p-3 border-t border-slate-800 text-xs text-slate-500 flex items-center ${
            sidebarCollapsed ? 'justify-between lg:justify-center lg:flex-col lg:gap-2' : 'justify-between'
          }`}
        >
          <span className="flex items-center gap-1" title="Loco.rs + WS">
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Loco.rs + WS</span>
          </span>
          <Link to="/status-check" title="Status Publik" className="hover:text-sky-400 flex items-center gap-1">
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Status Publik</span>
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-slate-800 bg-slate-900/70 backdrop-blur px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Mobile drawer button */}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer shrink-0"
              aria-label="Buka menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            {/* Desktop minimize/expand button */}
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
              aria-label={sidebarCollapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
              className="hidden lg:inline-flex items-center justify-center p-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer shrink-0"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            {routers.length > 0 && (
              <select
                value={effectiveRouterId || ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (nextId) {
                    setActiveRouterId(nextId);
                    try {
                      localStorage.setItem('managisp_active_router_id', nextId);
                    } catch {
                      // ignore storage errors
                    }
                    navigate(`/r/${nextId}/dashboard`);
                  }
                }}
                className="bg-slate-800 border border-slate-700 rounded-xs px-2 sm:px-3 py-1.5 text-xs sm:text-sm text-slate-200 min-w-0 max-w-[165px] sm:max-w-[260px] md:max-w-none truncate"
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

          <div className="flex items-center gap-2 sm:gap-4 text-sm shrink-0">
            {authProfile && (
              <div className="hidden sm:flex items-center gap-2 text-xs">
                <span className="text-slate-300 font-medium max-w-[120px] md:max-w-[180px] truncate">
                  {authProfile.full_name || authProfile.username}
                </span>
                <span className="px-2 py-0.5 rounded-xs bg-sky-950 border border-sky-800 text-sky-300 uppercase font-semibold text-[10px]">
                  {authProfile.role}
                </span>
              </div>
            )}
            {idleLeft !== null && (
              <span className="hidden md:flex items-center gap-1.5 text-slate-400" title="Auto Logout Idle Timer">
                <Clock className="w-4 h-4" />
                {fmtCountdown(idleLeft)}
              </span>
            )}
            <button
              onClick={handleLogout}
              title="Logout"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-rose-900/60 text-slate-200 hover:text-rose-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-4 lg:p-6 overflow-y-auto overflow-x-hidden">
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
              const isSelfServicePayroll = normalizedPath === '/payroll';
              const fullNormalized = `${normalizedPath}${location.search}`;
              const matchedExact = allPerms.filter((m) => m.path_pattern === fullNormalized);
              const matched =
                matchedExact.length > 0
                  ? matchedExact
                  : allPerms.filter((m) => m.path_pattern.split('?')[0] === normalizedPath);
              if (!isSelfServicePayroll && matched.length > 0 && !matched.some((m) => m.can_view)) {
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
