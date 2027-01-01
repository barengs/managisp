import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Edit3,
  FolderPlus,
  Grid3X3,
  GripVertical,
  ListChecks,
  Lock,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import {
  api,
  AppMenuGroupItem,
  AppMenuItem,
  AppRoleItem,
  RoleMatrixResponse,
  RoleMenuPermissionCell,
  UserAccountItem,
} from '../lib/api';
import {
  AlertBanner,
  Badge,
  DataColumn,
  DataTable,
  Modal,
  PageHeader,
  PasswordWithConfirm,
  StatCard,
  validatePasswordWithConfirmError,
} from '../components';
import { useAppDispatch } from '../store';
import { fetchMyAuth } from '../store/authSlice';
import { usePermission } from '../hooks/usePermission';

type RbacTab = 'matrix' | 'users' | 'roles' | 'menus';
type MatrixViewMode = 'all_roles' | 'per_role';

const ICON_OPTIONS = [
  'Layers',
  'Cable',
  'Network',
  'Wallet',
  'UserCog',
  'Settings',
  'Tags',
  'BookOpen',
  'GitCompareArrows',
  'Activity',
  'Users',
  'PieChart',
  'Printer',
  'Ticket',
  'Wifi',
  'Shield',
  'ShieldAlert',
  'BarChart3',
  'MessageSquare',
  'CreditCard',
  'Building2',
];

export const RbacPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { canCreate, canEdit, canDelete, isPlatformAdmin } = usePermission('rbac');
  const [tab, setTab] = useState<RbacTab>('matrix');
  const [matrixMode, setMatrixMode] = useState<MatrixViewMode>('all_roles');
  const [selectedRoleId, setSelectedRoleId] = useState<number>(0);

  const [users, setUsers] = useState<UserAccountItem[]>([]);
  const [roles, setRoles] = useState<AppRoleItem[]>([]);
  const [menuGroups, setMenuGroups] = useState<AppMenuGroupItem[]>([]);
  const [menus, setMenus] = useState<AppMenuItem[]>([]);
  const [matrixMap, setMatrixMap] = useState<Record<string, RoleMenuPermissionCell>>({});
  const [dirtyMatrix, setDirtyMatrix] = useState(false);

  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [savingMatrix, setSavingMatrix] = useState(false);

  // User modal
  const [showUserModal, setShowUserModal] = useState(false);
  const [editUserId, setEditUserId] = useState<number | null>(null);
  const [userForm, setUserForm] = useState({
    username: '',
    full_name: '',
    phone: '',
    role: 'kasir',
    active: true,
    password: '',
    confirm_password: '',
    create_employee: false,
    employee_position: '',
    employee_base_salary: '',
  });
  const [userModalErr, setUserModalErr] = useState<string | null>(null);

  // Role modal
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editRoleId, setEditRoleId] = useState<number | null>(null);
  const [roleForm, setRoleForm] = useState({
    slug: '',
    name: '',
    description: '',
  });

  // Menu modal
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [editMenuId, setEditMenuId] = useState<number | null>(null);
  const [menuForm, setMenuForm] = useState({
    parent_id: '',
    group_id: '',
    code: '',
    name: '',
    group_name: 'Manajemen',
    path_pattern: '',
    icon_name: 'Layers',
    sort_order: '50',
    is_active: true,
    is_system: false,
  });

  // Menu Group modal
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editGroupId, setEditGroupId] = useState<number | null>(null);
  const [groupForm, setGroupForm] = useState({
    code: '',
    name: '',
    scope: 'global' as 'global' | 'router',
    sort_order: '40',
    is_collapsible: false,
    is_active: true,
  });

  // Delete Menu Group modal (when group has menus)
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<AppMenuGroupItem | null>(null);
  const [moveMenusToGroupId, setMoveMenusToGroupId] = useState<string>('');

  // Drag & Drop menu hierarchy state
  const [dragMenuId, setDragMenuId] = useState<number | null>(null);
  const [dragStartX, setDragStartX] = useState<number>(0);
  const [dropTarget, setDropTarget] = useState<{
    id: number;
    mode: 'before' | 'after' | 'child';
    outdent: boolean;
  } | null>(null);
  const [dropGroupId, setDropGroupId] = useState<number | null>(null);
  const [collapsedMenuNodes, setCollapsedMenuNodes] = useState<Record<number, boolean>>({});

  const cellKey = (roleId: number, menuId: number) => `${roleId}:${menuId}`;

  const loadAll = useCallback(async () => {
    const [uList, rList, mRes] = await Promise.all([
      api<UserAccountItem[]>('/api/rbac/users'),
      api<AppRoleItem[]>('/api/rbac/roles'),
      api<RoleMatrixResponse>('/api/rbac/matrix'),
    ]);
    setUsers(uList);
    setRoles(rList);
    setMenuGroups(
      [...(mRes.groups || [])].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    );
    setMenus(mRes.menus);
    const nextMap: Record<string, RoleMenuPermissionCell> = {};
    for (const r of mRes.roles) {
      for (const m of mRes.menus) {
        nextMap[cellKey(r.id, m.id)] = {
          role_id: r.id,
          menu_id: m.id,
          can_view: false,
          can_create: false,
          can_edit: false,
          can_delete: false,
        };
      }
    }
    for (const p of mRes.permissions) {
      nextMap[cellKey(p.role_id, p.menu_id)] = p;
    }
    setMatrixMap(nextMap);
    setDirtyMatrix(false);
    if (!selectedRoleId && rList.length > 0) {
      const nonAdmin = rList.find((r) => r.slug !== 'admin') || rList[0];
      setSelectedRoleId(nonAdmin.id);
    }
  }, [selectedRoleId]);

  useEffect(() => {
    loadAll().catch((e) => setErrMsg(e instanceof Error ? e.message : 'Gagal memuat data RBAC'));
  }, []);

  const getCell = (roleId: number, menuId: number): RoleMenuPermissionCell =>
    matrixMap[cellKey(roleId, menuId)] || {
      role_id: roleId,
      menu_id: menuId,
      can_view: false,
      can_create: false,
      can_edit: false,
      can_delete: false,
    };

  const setCell = (roleId: number, menuId: number, patch: Partial<RoleMenuPermissionCell>) => {
    if (!canEdit) return;
    const k = cellKey(roleId, menuId);
    setMatrixMap((prev) => {
      const cur = prev[k] || {
        role_id: roleId,
        menu_id: menuId,
        can_view: false,
        can_create: false,
        can_edit: false,
        can_delete: false,
      };
      const merged = { ...cur, ...patch };
      // If any write permission is checked, auto-enable can_view
      if (merged.can_create || merged.can_edit || merged.can_delete) {
        merged.can_view = true;
      }
      // If view is turned off, clear C/E/D
      if (patch.can_view === false) {
        merged.can_create = false;
        merged.can_edit = false;
        merged.can_delete = false;
      }
      return { ...prev, [k]: merged };
    });
    setDirtyMatrix(true);
  };

  const handleSaveMatrix = async () => {
    setSavingMatrix(true);
    setErrMsg(null);
    try {
      const items = Object.values(matrixMap);
      await api('/api/rbac/matrix', {
        method: 'PUT',
        body: JSON.stringify({ items }),
      });
      setMsg('Role Matrix terhadap menu berhasil disimpan dan langsung aktif di sidebar.');
      setDirtyMatrix(false);
      await loadAll();
      dispatch(fetchMyAuth());
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan Role Matrix');
    } finally {
      setSavingMatrix(false);
    }
  };

  const buildMenuHierarchy = (list: AppMenuItem[]) => {
    const idSet = new Set(list.map((m) => m.id));
    const childrenMap = new Map<number | null, AppMenuItem[]>();
    const sorted = [...list].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    for (const m of sorted) {
      const pid = m.parent_id && idSet.has(m.parent_id) && m.parent_id !== m.id ? m.parent_id : null;
      const arr = childrenMap.get(pid) || [];
      arr.push(m);
      childrenMap.set(pid, arr);
    }

    const result: Array<{ menu: AppMenuItem; depth: number; hasChildren: boolean }> = [];
    const visited = new Set<number>();
    const walk = (parentId: number | null, depth: number) => {
      const kids = childrenMap.get(parentId) || [];
      for (const m of kids) {
        if (visited.has(m.id)) continue;
        visited.add(m.id);
        const subKids = childrenMap.get(m.id) || [];
        result.push({ menu: m, depth, hasChildren: subKids.length > 0 });
        walk(m.id, depth + 1);
      }
    };
    walk(null, 0);
    // Append any leftover disconnected nodes defensively
    for (const m of sorted) {
      if (!visited.has(m.id)) {
        result.push({ menu: m, depth: 0, hasChildren: false });
      }
    }
    return result;
  };

  const isDescendant = (list: AppMenuItem[], candidateId: number, ancestorId: number): boolean => {
    const byId = new Map(list.map((m) => [m.id, m]));
    let cur: number | null = candidateId;
    let steps = 0;
    while (cur != null && steps < 32) {
      if (cur === ancestorId) return true;
      cur = byId.get(cur)?.parent_id ?? null;
      steps++;
    }
    return false;
  };

  const persistMenuOrder = async (nextMenus: AppMenuItem[], feedbackMsg?: string) => {
    const ordered = buildMenuHierarchy(nextMenus).map((row, idx) => ({
      id: row.menu.id,
      parent_id: row.menu.parent_id,
      group_id: row.menu.group_id ?? null,
      sort_order: (idx + 1) * 10,
      group_name: row.menu.group_name,
    }));
    const sortMap = new Map(ordered.map((o) => [o.id, o]));
    setMenus(
      nextMenus
        .map((m) => {
          const upd = sortMap.get(m.id);
          return upd ? { ...m, sort_order: upd.sort_order } : m;
        })
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    );
    try {
      await api('/api/rbac/menus/reorder', {
        method: 'PUT',
        body: JSON.stringify({ items: ordered }),
      });
      if (feedbackMsg) setMsg(feedbackMsg);
      dispatch(fetchMyAuth());
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan urutan menu');
      await loadAll();
    }
  };

  const handleReorderGroup = async (groupId: number, direction: 'up' | 'down') => {
    const sorted = [...menuGroups].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const idx = sorted.findIndex((g) => g.id === groupId);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const reordered = [...sorted];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);
    const items = reordered.map((g, i) => ({ id: g.id, sort_order: (i + 1) * 10 }));
    setMenuGroups(reordered.map((g, i) => ({ ...g, sort_order: (i + 1) * 10 })));
    try {
      await api('/api/rbac/menu-groups/reorder', {
        method: 'PUT',
        body: JSON.stringify({ items }),
      });
      setMsg(`Urutan grup "${moved.name}" diperbarui.`);
      dispatch(fetchMyAuth());
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah urutan grup');
      await loadAll();
    }
  };

  const handleDropOnGroup = async (sourceId: number, targetGroup: AppMenuGroupItem) => {
    const source = menus.find((m) => m.id === sourceId);
    if (!source) return;
    const nextMenus = menus.map((m) => {
      if (m.id === sourceId) {
        return {
          ...m,
          parent_id: null,
          group_id: targetGroup.id,
          group_name: targetGroup.name,
        };
      }
      if (isDescendant(menus, m.id, sourceId)) {
        return {
          ...m,
          group_id: targetGroup.id,
          group_name: targetGroup.name,
        };
      }
      return m;
    });
    await persistMenuOrder(nextMenus, `"${source.name}" dipindahkan ke grup "${targetGroup.name}".`);
  };

  const handleDropOnMenu = async (
    sourceId: number,
    target: AppMenuItem,
    mode: 'before' | 'after' | 'child',
    outdent: boolean,
  ) => {
    if (sourceId === target.id || isDescendant(menus, target.id, sourceId)) return;
    const flat = buildMenuHierarchy(menus).map((r) => r.menu);
    const source = flat.find((m) => m.id === sourceId);
    if (!source) return;

    const rest = flat.filter((m) => m.id !== sourceId);
    const tIdx = rest.findIndex((m) => m.id === target.id);
    if (tIdx < 0) return;

    const nextParentId =
      mode === 'child'
        ? target.id
        : outdent
        ? null
        : target.parent_id ?? null;

    const updatedSource: AppMenuItem = {
      ...source,
      parent_id: nextParentId,
      group_id: target.group_id ?? null,
      group_name: target.group_name,
    };

    // Move source and keep any direct children aligned in group
    let insertAt = tIdx;
    if (mode === 'after' || mode === 'child') {
      insertAt = tIdx + 1;
      while (insertAt < rest.length && isDescendant(menus, rest[insertAt].id, target.id)) {
        insertAt++;
      }
    }

    const reorderedList = [...rest.slice(0, insertAt), updatedSource, ...rest.slice(insertAt)].map((m) => {
      if (isDescendant(menus, m.id, sourceId) && m.id !== sourceId) {
        return { ...m, group_id: target.group_id ?? null, group_name: target.group_name };
      }
      return m;
    });

    const withSequentialOrder = reorderedList.map((m, idx) => ({
      ...m,
      sort_order: (idx + 1) * 10,
    }));

    const label =
      mode === 'child'
        ? `"${source.name}" dijadikan sub-menu dari "${target.name}".`
        : `"${source.name}" dipindahkan.`;
    await persistMenuOrder(withSequentialOrder, label);
  };

  const groupedMenuSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const tree = buildMenuHierarchy(menus);
    const sortedGroups = [...menuGroups].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const byGroupId = new Map<number, Array<{ menu: AppMenuItem; depth: number; hasChildren: boolean }>>();
    const orphansByName = new Map<string, Array<{ menu: AppMenuItem; depth: number; hasChildren: boolean }>>();

    for (const row of tree) {
      const m = row.menu;
      if (
        q &&
        !m.name.toLowerCase().includes(q) &&
        !m.code.toLowerCase().includes(q) &&
        !m.group_name.toLowerCase().includes(q)
      ) {
        continue;
      }
      if (m.group_id != null && sortedGroups.some((g) => g.id === m.group_id)) {
        const list = byGroupId.get(m.group_id) || [];
        list.push(row);
        byGroupId.set(m.group_id, list);
      } else {
        const list = orphansByName.get(m.group_name) || [];
        list.push(row);
        orphansByName.set(m.group_name, list);
      }
    }

    const sections: Array<{
      key: string;
      group: AppMenuGroupItem | null;
      label: string;
      rows: Array<{ menu: AppMenuItem; depth: number; hasChildren: boolean }>;
    }> = [];

    for (const g of sortedGroups) {
      const rows = byGroupId.get(g.id) || [];
      if (q && rows.length === 0 && !g.name.toLowerCase().includes(q) && !g.code.toLowerCase().includes(q)) {
        continue;
      }
      sections.push({ key: `grp:${g.id}`, group: g, label: g.name, rows });
    }
    for (const [label, rows] of orphansByName.entries()) {
      sections.push({ key: `orphan:${label}`, group: null, label, rows });
    }
    return sections;
  }, [menus, menuGroups, search]);

  const groupedMenus = useMemo(
    () =>
      groupedMenuSections
        .filter((s) => s.rows.length > 0)
        .map((s) => [s.label, s.rows] as [string, Array<{ menu: AppMenuItem; depth: number; hasChildren: boolean }>]),
    [groupedMenuSections],
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.full_name.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q),
    );
  }, [users, search]);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  const userColumns: DataColumn<UserAccountItem>[] = [
    ...(canEdit || canDelete
      ? [
          {
            key: 'actions',
            header: 'Aksi',
            render: (u: UserAccountItem) => (
              <div className="flex items-center gap-1.5">
                {canEdit && (
                  <>
                    <button
                      type="button"
                      title="Edit User"
                      onClick={() => {
                        setEditUserId(u.id);
                        setUserForm({
                          username: u.username,
                          full_name: u.full_name || '',
                          phone: u.phone || '',
                          role: u.role,
                          active: u.active,
                          password: '',
                          confirm_password: '',
                          create_employee: false,
                          employee_position: '',
                          employee_base_salary: '',
                        });
                        setUserModalErr(null);
                        setShowUserModal(true);
                      }}
                      className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-400 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title={u.active ? 'Nonaktifkan User' : 'Aktifkan User'}
                      onClick={async () => {
                        setErrMsg(null);
                        try {
                          await api(`/api/rbac/users/${u.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ active: !u.active }),
                          });
                          await loadAll();
                        } catch (err: unknown) {
                          setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah status user');
                        }
                      }}
                      className={`p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer ${
                        u.active ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {u.active ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                    </button>
                  </>
                )}
                {canDelete && (
                  <button
                    type="button"
                    title="Hapus User"
                    onClick={async () => {
                      if (!confirm(`Hapus akun user "${u.username}"?`)) return;
                      setErrMsg(null);
                      try {
                        await api(`/api/rbac/users/${u.id}`, { method: 'DELETE' });
                        await loadAll();
                      } catch (err: unknown) {
                        setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus user');
                      }
                    }}
                    className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'username',
      header: 'Username & Nama Lengkap',
      render: (u) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono font-semibold text-white">{u.username}</span>
            {u.linked_employee_code && (
              <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800/70">
                {u.linked_employee_code}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-400">{u.full_name || '—'}</div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (u) => {
        const rName = roles.find((r) => r.slug === u.role)?.name || u.role;
        return (
          <Badge tone={u.role === 'admin' ? 'info' : 'neutral'}>
            {rName} ({u.role})
          </Badge>
        );
      },
    },
    {
      key: 'phone',
      header: 'No. HP',
      render: (u) => <span className="text-slate-300">{u.phone || '—'}</span>,
    },
    {
      key: 'active',
      header: 'Status',
      render: (u) =>
        u.active ? <Badge tone="success">Aktif</Badge> : <Badge tone="danger">Nonaktif</Badge>,
    },
  ];

  const roleColumns: DataColumn<AppRoleItem>[] = [
    {
      key: 'actions',
      header: 'Aksi',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedRoleId(r.id);
              setMatrixMode('per_role');
              setTab('matrix');
            }}
            className="px-2 py-1 rounded-xs bg-sky-600/20 border border-sky-500/40 text-sky-300 hover:border-sky-400 text-[11px] cursor-pointer"
          >
            {canEdit ? 'Atur Matrix' : 'Lihat Matrix'}
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditRoleId(r.id);
                setRoleForm({ slug: r.slug, name: r.name, description: r.description });
                setShowRoleModal(true);
              }}
              className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-400 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
          )}
          {canDelete && !r.is_system && (
            <button
              type="button"
              onClick={async () => {
                if (!confirm(`Hapus role "${r.name}"?`)) return;
                setErrMsg(null);
                try {
                  await api(`/api/rbac/roles/${r.id}`, { method: 'DELETE' });
                  await loadAll();
                } catch (err: unknown) {
                  setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus role');
                }
              }}
              className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-rose-400 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Nama Role & Slug',
      render: (r) => (
        <div>
          <div className="font-semibold text-white flex items-center gap-1.5">
            <span>{r.name}</span>
            {r.is_system && <Badge tone="info">System</Badge>}
          </div>
          <div className="font-mono text-[11px] text-slate-400">{r.slug}</div>
        </div>
      ),
    },
    {
      key: 'desc',
      header: 'Deskripsi',
      render: (r) => <span className="text-slate-300">{r.description || '—'}</span>,
    },
    {
      key: 'count',
      header: 'Jumlah User',
      align: 'right',
      render: (r) => <span className="font-semibold text-sky-300">{r.user_count || 0} user</span>,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Management User, Menu & Role Matrix"
        subtitle="Kelola akun operator, struktur menu aplikasi, dan hak akses (View / Create / Edit / Delete) menggunakan Role Matrix terhadap menu."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-xs">
              {(
                [
                  ['matrix', 'Role Matrix Menu'],
                  ['users', `Users (${users.length})`],
                  ['roles', `Roles (${roles.length})`],
                  ['menus', `Menus (${menus.length})`],
                ] as [RbacTab, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                    tab === k ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'users' && canCreate && (
              <button
                onClick={() => {
                  setEditUserId(null);
                  setUserForm({
                    username: '',
                    full_name: '',
                    phone: '',
                    role: roles[1]?.slug || 'admin',
                    active: true,
                    password: '',
                    confirm_password: '',
                    create_employee: false,
                    employee_position: '',
                    employee_base_salary: '',
                  });
                  setUserModalErr(null);
                  setShowUserModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah User
              </button>
            )}
            {tab === 'roles' && canCreate && (
              <button
                onClick={() => {
                  setEditRoleId(null);
                  setRoleForm({ slug: '', name: '', description: '' });
                  setShowRoleModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Role
              </button>
            )}
            {tab === 'menus' && isPlatformAdmin && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const maxOrder = menuGroups.reduce((acc, g) => Math.max(acc, g.sort_order), 0);
                    setEditGroupId(null);
                    setGroupForm({
                      code: '',
                      name: '',
                      scope: 'global',
                      sort_order: String(maxOrder + 10),
                      is_collapsible: false,
                      is_active: true,
                    });
                    setShowGroupModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" /> Tambah Grup
                </button>
                <button
                  onClick={() => {
                    const firstGrp = menuGroups[0];
                    setEditMenuId(null);
                    setMenuForm({
                      parent_id: '',
                      group_id: firstGrp ? String(firstGrp.id) : '',
                      code: '',
                      name: '',
                      group_name: firstGrp?.name || 'Manajemen',
                      path_pattern: '',
                      icon_name: 'Layers',
                      sort_order: '70',
                      is_active: true,
                      is_system: false,
                    });
                    setShowMenuModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Tambah Menu
                </button>
              </div>
            )}
          </div>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total User" value={`${users.filter((u) => u.active).length} / ${users.length} aktif`} tone="emerald" />
        <StatCard label="Total Role" value={roles.length} tone="sky" />
        <StatCard label="Menu Aktif" value={`${menus.filter((m) => m.is_active).length} / ${menus.length}`} tone="sky" />
        <StatCard label="Status Role Matrix" value={dirtyMatrix ? 'Belum Disimpan' : 'Tersinkron'} tone={dirtyMatrix ? 'amber' : 'emerald'} />
      </div>

      {/* Filter Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari menu, username, atau grup..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
        </div>

        {tab === 'matrix' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-slate-950 p-0.5 rounded-xs border border-slate-800">
              <button
                type="button"
                onClick={() => setMatrixMode('all_roles')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xs cursor-pointer ${
                  matrixMode === 'all_roles' ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" /> Matrix Semua Role
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode('per_role')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xs cursor-pointer ${
                  matrixMode === 'per_role' ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" /> Detail CRUD per Role
              </button>
            </div>

            {matrixMode === 'per_role' && (
              <select
                value={selectedRole?.id || ''}
                onChange={(e) => setSelectedRoleId(Number(e.target.value))}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    Role: {r.name} ({r.slug})
                  </option>
                ))}
              </select>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={handleSaveMatrix}
                disabled={savingMatrix}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs font-semibold cursor-pointer ${
                  dirtyMatrix
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-sky-600 hover:bg-sky-500 text-white'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                {savingMatrix ? 'Menyimpan...' : 'Simpan Role Matrix'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: ROLE MATRIX TERHADAP MENU */}
      {tab === 'matrix' && matrixMode === 'all_roles' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-300 border-b border-slate-800">
              <tr>
                <th className="p-3 min-w-[240px]">Menu &amp; Path</th>
                {roles.map((r) => (
                  <th key={r.id} className="p-3 text-center min-w-[130px]">
                    <div className="font-semibold text-white">{r.name}</div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRoleId(r.id);
                        setMatrixMode('per_role');
                      }}
                      className="text-[10px] text-sky-400 hover:underline font-normal cursor-pointer"
                    >
                      Atur Detail CRUD →
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {groupedMenus.map(([group, list]) => (
                <React.Fragment key={group}>
                  <tr className="bg-slate-950/70">
                    <td colSpan={roles.length + 1} className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-sky-400">
                      Grup: {group}
                    </td>
                  </tr>
                  {list.map(({ menu: m, depth }) => (
                    <tr key={m.id} className={`hover:bg-slate-800/30 ${!m.is_active ? 'opacity-50' : ''}`}>
                      <td className="p-3">
                        <div style={{ paddingLeft: `${depth * 20}px` }} className="flex items-center gap-1.5">
                          {depth > 0 && <CornerDownRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                          <div>
                            <div className="font-medium text-white">{m.name}</div>
                            <div className="text-[10px] font-mono text-slate-400">{m.code} • {m.path_pattern}</div>
                          </div>
                        </div>
                      </td>
                      {roles.map((r) => {
                        const cell = getCell(r.id, m.id);
                        const locked = r.slug === 'admin' && (m.code === 'rbac' || m.code === 'settings');
                        const crudCount =
                          (cell.can_view ? 1 : 0) +
                          (cell.can_create ? 1 : 0) +
                          (cell.can_edit ? 1 : 0) +
                          (cell.can_delete ? 1 : 0);
                        return (
                          <td key={r.id} className="p-3 text-center">
                            <div className="inline-flex flex-col items-center gap-1">
                              <input
                                type="checkbox"
                                checked={cell.can_view}
                                disabled={locked}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setCell(r.id, m.id, {
                                    can_view: checked,
                                    can_create: checked && r.slug === 'admin',
                                    can_edit: checked && r.slug === 'admin',
                                    can_delete: checked && r.slug === 'admin',
                                  });
                                }}
                                className="w-4 h-4 rounded-xs accent-sky-500 cursor-pointer disabled:opacity-50"
                              />
                              <span className="text-[10px] text-slate-400">
                                {crudCount === 4 ? 'Full CRUD' : cell.can_view ? `${crudCount}/4 izin` : 'Terkunci'}
                              </span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'matrix' && matrixMode === 'per_role' && selectedRole && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
          <div className="p-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-950/50">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              <span>
                Konfigurasi Detail Hak Akses untuk Role: <strong className="text-white">{selectedRole.name}</strong>
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  for (const { menu: m } of groupedMenus.flatMap(([, list]) => list)) {
                    setCell(selectedRole.id, m.id, {
                      can_view: true,
                      can_create: true,
                      can_edit: true,
                      can_delete: true,
                    });
                  }
                }}
                className="px-2.5 py-1 rounded-xs bg-emerald-950 border border-emerald-700 text-emerald-300 cursor-pointer"
              >
                <CheckSquare className="w-3 h-3 inline mr-1" /> Pilih Semua Penuh
              </button>
              {selectedRole.slug !== 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    for (const m of menus) {
                      setCell(selectedRole.id, m.id, {
                        can_view: false,
                        can_create: false,
                        can_edit: false,
                        can_delete: false,
                      });
                    }
                  }}
                  className="px-2.5 py-1 rounded-xs bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
                >
                  Kosongkan Semua
                </button>
              )}
            </div>
          </div>

          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Menu</th>
                <th className="p-3 text-center">Lihat (Sidebar &amp; Halaman)</th>
                <th className="p-3 text-center">Tambah (Create)</th>
                <th className="p-3 text-center">Ubah (Edit)</th>
                <th className="p-3 text-center">Hapus / Void (Delete)</th>
                <th className="p-3 text-center">Full Row</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {groupedMenus.map(([group, list]) => (
                <React.Fragment key={group}>
                  <tr className="bg-slate-950/70">
                    <td colSpan={6} className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-sky-400">
                      Grup: {group}
                    </td>
                  </tr>
                  {list.map(({ menu: m, depth }) => {
                    const cell = getCell(selectedRole.id, m.id);
                    const locked =
                      selectedRole.slug === 'admin' && (m.code === 'rbac' || m.code === 'settings');
                    const allChecked =
                      cell.can_view && cell.can_create && cell.can_edit && cell.can_delete;
                    return (
                      <tr key={m.id} className="hover:bg-slate-800/30">
                        <td className="p-3">
                          <div style={{ paddingLeft: `${depth * 20}px` }} className="flex items-center gap-1.5">
                            {depth > 0 && <CornerDownRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                            <div>
                              <div className="font-medium text-white">{m.name}</div>
                              <div className="text-[10px] font-mono text-slate-400">{m.code} • {m.path_pattern}</div>
                            </div>
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={cell.can_view}
                            disabled={locked}
                            onChange={(e) => setCell(selectedRole.id, m.id, { can_view: e.target.checked })}
                            className="w-4 h-4 accent-sky-500 cursor-pointer"
                          />
                        </td>
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={cell.can_create}
                            disabled={locked}
                            onChange={(e) => setCell(selectedRole.id, m.id, { can_create: e.target.checked })}
                            className="w-4 h-4 accent-emerald-500 cursor-pointer"
                          />
                        </td>
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={cell.can_edit}
                            disabled={locked}
                            onChange={(e) => setCell(selectedRole.id, m.id, { can_edit: e.target.checked })}
                            className="w-4 h-4 accent-amber-500 cursor-pointer"
                          />
                        </td>
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={cell.can_delete}
                            disabled={locked}
                            onChange={(e) => setCell(selectedRole.id, m.id, { can_delete: e.target.checked })}
                            className="w-4 h-4 accent-rose-500 cursor-pointer"
                          />
                        </td>
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() =>
                              setCell(selectedRole.id, m.id, {
                                can_view: !allChecked,
                                can_create: !allChecked,
                                can_edit: !allChecked,
                                can_delete: !allChecked,
                              })
                            }
                            className="px-2 py-0.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-[11px] cursor-pointer disabled:opacity-40"
                          >
                            {allChecked ? 'Clear' : 'All'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: USER MANAGEMENT */}
      {tab === 'users' && (
        <DataTable
          columns={userColumns}
          data={filteredUsers}
          rowKey={(u) => u.id}
          defaultPageSize={10}
          emptyMessage={
            <div className="py-4">
              <Users className="w-6 h-6 mx-auto mb-1 opacity-40" />
              Belum ada data user.
            </div>
          }
        />
      )}

      {/* TAB 3: ROLE MANAGEMENT */}
      {tab === 'roles' && (
        <DataTable
          columns={roleColumns}
          data={roles}
          rowKey={(r) => r.id}
          defaultPageSize={10}
          emptyMessage="Belum ada data role."
        />
      )}

      {/* TAB 4: MENU MANAGEMENT (DRAG & DROP HIRARKI + ANAK PANAH) */}
      {tab === 'menus' && (
        <div className="space-y-4">
          {isPlatformAdmin ? (
            <div className="p-3 rounded-xs bg-slate-900 border border-sky-900/60 text-xs text-sky-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>Panduan Drag &amp; Drop Menu:</strong> Seret baris <strong>ke atas / bawah</strong> untuk mengubah urutan, atau seret{' '}
                <strong>ke samping kanan</strong> di atas menu target untuk menjadikannya <strong>Sub-Menu (↳)</strong> (atau geser ke kiri / klik tombol panah{' '}
                <span className="font-mono bg-slate-800 px-1 rounded-xs">↑ ↓ ← →</span>).
              </div>
              <span className="text-[11px] text-slate-400">Perubahan langsung tersimpan &amp; tampil di Sidebar</span>
            </div>
          ) : (
            <div className="p-3 rounded-xs bg-amber-950/40 border border-amber-800/60 text-xs text-amber-200">
              Mode lihat saja: struktur, urutan, tambah, ubah, dan hapus menu global hanya tersedia untuk akun <strong>Super Admin Platform</strong>.
            </div>
          )}

          {groupedMenuSections.map((section, sectionIdx) => {
            const grp = section.group;
            const rows = section.rows;
            const visibleRows = rows.filter((r) => {
              if (!r.menu.parent_id) return true;
              return !collapsedMenuNodes[r.menu.parent_id];
            });
            const isGroupDropHighlight = grp != null && dropGroupId === grp.id;

            return (
              <div
                key={section.key}
                className={`bg-slate-900 border rounded-xs overflow-hidden transition-colors ${
                  isGroupDropHighlight ? 'border-sky-400 ring-1 ring-sky-400/50' : 'border-slate-800'
                } ${grp && !grp.is_active ? 'opacity-70' : ''}`}
              >
                <div
                  onDragOver={(e) => {
                    if (!isPlatformAdmin || !dragMenuId || !grp) return;
                    e.preventDefault();
                    setDropTarget(null);
                    setDropGroupId(grp.id);
                  }}
                  onDragLeave={() => {
                    if (grp && dropGroupId === grp.id) setDropGroupId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (isPlatformAdmin && dragMenuId && grp) {
                      handleDropOnGroup(dragMenuId, grp);
                    }
                    setDragMenuId(null);
                    setDropTarget(null);
                    setDropGroupId(null);
                  }}
                  className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                      Grup: {section.label} ({rows.length} menu)
                    </span>
                    {grp && (
                      <>
                        <Badge tone={grp.scope === 'router' ? 'info' : 'neutral'}>
                          {grp.scope === 'router' ? 'Scope: Router' : 'Scope: Global'}
                        </Badge>
                        {grp.is_collapsible && <Badge tone="neutral">Collapsible</Badge>}
                        {!grp.is_active && <Badge tone="warning">Tersembunyi</Badge>}
                        <span className="font-mono text-[10px] text-slate-500">
                          {grp.code} • order: {grp.sort_order}
                        </span>
                      </>
                    )}
                  </div>

                  {isPlatformAdmin && grp && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Naikkan Urutan Grup"
                        disabled={sectionIdx === 0}
                        onClick={() => handleReorderGroup(grp.id, 'up')}
                        className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Turunkan Urutan Grup"
                        disabled={sectionIdx >= menuGroups.length - 1}
                        onClick={() => handleReorderGroup(grp.id, 'down')}
                        className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Edit Grup"
                        onClick={() => {
                          setEditGroupId(grp.id);
                          setGroupForm({
                            code: grp.code,
                            name: grp.name,
                            scope: grp.scope === 'router' ? 'router' : 'global',
                            sort_order: String(grp.sort_order),
                            is_collapsible: grp.is_collapsible,
                            is_active: grp.is_active,
                          });
                          setShowGroupModal(true);
                        }}
                        className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-400 cursor-pointer ml-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title={grp.is_active ? 'Sembunyikan Seluruh Grup' : 'Tampilkan Grup'}
                        onClick={async () => {
                          setErrMsg(null);
                          try {
                            await api(`/api/rbac/menu-groups/${grp.id}`, {
                              method: 'PUT',
                              body: JSON.stringify({
                                name: grp.name,
                                scope: grp.scope,
                                sort_order: grp.sort_order,
                                is_collapsible: grp.is_collapsible,
                                is_active: !grp.is_active,
                              }),
                            });
                            setMsg(
                              grp.is_active
                                ? `Grup "${grp.name}" disembunyikan dari Sidebar.`
                                : `Grup "${grp.name}" ditampilkan kembali di Sidebar.`,
                            );
                            await loadAll();
                            dispatch(fetchMyAuth());
                          } catch (err: unknown) {
                            setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah status grup');
                          }
                        }}
                        className={`p-1 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer ${
                          grp.is_active ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {grp.is_active ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        title="Hapus Grup"
                        disabled={menuGroups.length <= 1}
                        onClick={async () => {
                          setErrMsg(null);
                          if (rows.length > 0) {
                            const fallbackTarget = menuGroups.find((g) => g.id !== grp.id);
                            setMoveMenusToGroupId(fallbackTarget ? String(fallbackTarget.id) : '');
                            setDeleteGroupTarget(grp);
                            return;
                          }
                          if (!confirm(`Hapus grup kosong "${grp.name}"?`)) return;
                          try {
                            await api(`/api/rbac/menu-groups/${grp.id}`, { method: 'DELETE' });
                            setMsg(`Grup "${grp.name}" berhasil dihapus.`);
                            await loadAll();
                            dispatch(fetchMyAuth());
                          } catch (err: unknown) {
                            setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus grup');
                          }
                        }}
                        className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-rose-400 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="divide-y divide-slate-800">
                  {visibleRows.length === 0 && (
                    <div
                      onDragOver={(e) => {
                        if (!isPlatformAdmin || !dragMenuId || !grp) return;
                        e.preventDefault();
                        setDropTarget(null);
                        setDropGroupId(grp.id);
                      }}
                      onDragLeave={() => {
                        if (grp && dropGroupId === grp.id) setDropGroupId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (isPlatformAdmin && dragMenuId && grp) {
                          handleDropOnGroup(dragMenuId, grp);
                        }
                        setDragMenuId(null);
                        setDropTarget(null);
                        setDropGroupId(null);
                      }}
                      className={`px-4 py-5 text-center text-xs transition-colors ${
                        isGroupDropHighlight
                          ? 'bg-sky-950/50 text-sky-300 font-medium'
                          : 'text-slate-500'
                      }`}
                    >
                      {isGroupDropHighlight
                        ? `Lepas menu di sini untuk memindahkan ke grup "${section.label}"`
                        : 'Belum ada menu di grup ini. Seret menu ke sini atau tambah menu baru.'}
                    </div>
                  )}
                  {visibleRows.map(({ menu: m, depth, hasChildren }, rowIdx) => {
                    const isDragged = dragMenuId === m.id;
                    const activeDrop = dropTarget?.id === m.id ? dropTarget : null;
                    const isCollapsed = collapsedMenuNodes[m.id] ?? false;

                    // Neighbor menu at top-level above for quick "Indent -> Sub-Menu" button
                    const prevSameGroupRow = rowIdx > 0 ? visibleRows[rowIdx - 1].menu : null;

                    return (
                      <div
                        key={m.id}
                        draggable={isPlatformAdmin}
                        onDragStart={(e) => {
                          if (!isPlatformAdmin) return;
                          setDragMenuId(m.id);
                          setDragStartX(e.clientX);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(m.id));
                        }}
                        onDragEnd={() => {
                          setDragMenuId(null);
                          setDropTarget(null);
                          setDropGroupId(null);
                        }}
                        onDragOver={(e) => {
                          if (!isPlatformAdmin || !dragMenuId || dragMenuId === m.id || isDescendant(menus, m.id, dragMenuId)) {
                            return;
                          }
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const dx = e.clientX - dragStartX;
                          if (dx >= 34) {
                            setDropTarget({ id: m.id, mode: 'child', outdent: false });
                          } else if (e.clientY < rect.top + rect.height / 2) {
                            setDropTarget({ id: m.id, mode: 'before', outdent: dx <= -34 });
                          } else {
                            setDropTarget({ id: m.id, mode: 'after', outdent: dx <= -34 });
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (isPlatformAdmin && dragMenuId && dropTarget && dropTarget.id === m.id) {
                            handleDropOnMenu(dragMenuId, m, dropTarget.mode, dropTarget.outdent);
                          }
                          setDragMenuId(null);
                          setDropTarget(null);
                        }}
                        style={{ paddingLeft: `${12 + depth * 28}px` }}
                        className={`pr-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs transition-all select-none ${
                          isDragged ? 'opacity-40 bg-slate-800' : 'hover:bg-slate-800/40'
                        } ${!m.is_active ? 'opacity-60' : ''} ${
                          activeDrop?.mode === 'before'
                            ? 'border-t-2 border-t-sky-400'
                            : activeDrop?.mode === 'after'
                            ? 'border-b-2 border-b-sky-400'
                            : activeDrop?.mode === 'child'
                            ? 'bg-cyan-950/60 ring-1 ring-inset ring-cyan-500 pl-10'
                            : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isPlatformAdmin && (
                            <GripVertical className="w-4 h-4 text-slate-500 cursor-grab active:cursor-grabbing shrink-0" />
                          )}
                          {hasChildren ? (
                            <button
                              type="button"
                              title={isCollapsed ? 'Tampilkan Sub-Menu' : 'Sembunyikan Sub-Menu'}
                              onClick={() =>
                                setCollapsedMenuNodes((prev) => ({ ...prev, [m.id]: !isCollapsed }))
                              }
                              className="p-0.5 rounded-xs hover:bg-slate-700 text-sky-400 cursor-pointer"
                            >
                              {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          ) : depth > 0 ? (
                            <CornerDownRight className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                          ) : (
                            <span className="w-4 shrink-0" />
                          )}

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-white">{m.name}</span>
                              {depth > 0 && <Badge tone="info">Sub-Menu</Badge>}
                              {hasChildren && (
                                <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-slate-800 text-sky-300">
                                  Parent (▼)
                                </span>
                              )}
                              {m.is_system && <Badge tone="neutral">Built-in</Badge>}
                              {!m.is_active && <Badge tone="warning">Tersembunyi</Badge>}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400 truncate">
                              {m.code} • {m.path_pattern} • order: {m.sort_order}
                            </div>
                          </div>
                        </div>

                        {isPlatformAdmin && (
                        <div className="flex items-center gap-1">
                          {activeDrop?.mode === 'child' && (
                            <span className="px-2 py-0.5 rounded-xs bg-cyan-600 text-white text-[10px] font-semibold mr-2">
                              ↳ Lepas untuk jadi Sub-Menu
                            </span>
                          )}
                          <button
                            type="button"
                            title="Geser ke Atas"
                            disabled={rowIdx === 0}
                            onClick={() => {
                              if (prevSameGroupRow) {
                                handleDropOnMenu(m.id, prevSameGroupRow, 'before', false);
                              }
                            }}
                            className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Geser ke Bawah"
                            disabled={rowIdx >= visibleRows.length - 1}
                            onClick={() => {
                              const nextMenu = visibleRows[rowIdx + 1]?.menu;
                              if (nextMenu) {
                                handleDropOnMenu(m.id, nextMenu, 'after', false);
                              }
                            }}
                            className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Keluarkan dari Sub-Menu (geser ke kiri)"
                            disabled={!m.parent_id}
                            onClick={() => {
                              const nextList = menus.map((item) =>
                                item.id === m.id ? { ...item, parent_id: null } : item,
                              );
                              persistMenuOrder(nextList, `"${m.name}" dikembalikan ke Menu Utama.`);
                            }}
                            className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-amber-300 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Jadikan Sub-Menu dari menu di atasnya (geser ke kanan)"
                            disabled={!prevSameGroupRow || prevSameGroupRow.id === m.id}
                            onClick={() => {
                              if (prevSameGroupRow) {
                                const targetParent = prevSameGroupRow.parent_id || prevSameGroupRow.id;
                                const nextList = menus.map((item) =>
                                  item.id === m.id ? { ...item, parent_id: targetParent } : item,
                                );
                                persistMenuOrder(nextList, `"${m.name}" dijadikan Sub-Menu.`);
                              }
                            }}
                            className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-cyan-300 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Edit Menu"
                            onClick={() => {
                              const resolvedGid =
                                m.group_id ??
                                menuGroups.find((g) => g.name.toLowerCase() === m.group_name.toLowerCase())?.id ??
                                menuGroups[0]?.id;
                              setEditMenuId(m.id);
                              setMenuForm({
                                parent_id: m.parent_id ? String(m.parent_id) : '',
                                group_id: resolvedGid ? String(resolvedGid) : '',
                                code: m.code,
                                name: m.name,
                                group_name: m.group_name,
                                path_pattern: m.path_pattern,
                                icon_name: m.icon_name,
                                sort_order: String(m.sort_order),
                                is_active: m.is_active,
                                is_system: m.is_system,
                              });
                              setShowMenuModal(true);
                            }}
                            className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-400 cursor-pointer ml-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title={m.is_active ? 'Sembunyikan Menu' : 'Tampilkan Menu'}
                            onClick={async () => {
                              setErrMsg(null);
                              try {
                                await api(`/api/rbac/menus/${m.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({
                                    parent_id: m.parent_id,
                                    group_id: m.group_id ?? null,
                                    name: m.name,
                                    group_name: m.group_name,
                                    path_pattern: m.path_pattern,
                                    is_active: !m.is_active,
                                  }),
                                });
                                await loadAll();
                                dispatch(fetchMyAuth());
                              } catch (err: unknown) {
                                setErrMsg(err instanceof Error ? err.message : 'Gagal update menu');
                              }
                            }}
                            className={`p-1 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer ${
                              m.is_active ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {m.is_active ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          </button>
                          {!m.is_system && (
                            <button
                              type="button"
                              title="Hapus Menu"
                              onClick={async () => {
                                if (!confirm(`Hapus menu "${m.name}"?`)) return;
                                await api(`/api/rbac/menus/${m.id}`, { method: 'DELETE' });
                                await loadAll();
                                dispatch(fetchMyAuth());
                              }}
                              className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL TAMBAH / EDIT USER */}
      <Modal
        open={showUserModal}
        onClose={() => setShowUserModal(false)}
        title={editUserId ? 'Edit Pengguna Sistem' : 'Tambah Pengguna Sistem Baru'}
        subtitle="Password di-hash menggunakan Argon2id. Hak akses halaman mengikuti Role pada Role Matrix."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            setUserModalErr(null);
            const pwErr = validatePasswordWithConfirmError(
              userForm.password,
              userForm.confirm_password,
              !editUserId,
            );
            if (pwErr) {
              setUserModalErr(pwErr);
              return;
            }
            try {
              if (editUserId) {
                await api(`/api/rbac/users/${editUserId}`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    username: userForm.username,
                    full_name: userForm.full_name,
                    phone: userForm.phone,
                    role: userForm.role,
                    active: userForm.active,
                    password: userForm.password || null,
                    confirm_password: userForm.password ? userForm.confirm_password : null,
                  }),
                });
              } else {
                await api('/api/rbac/users', {
                  method: 'POST',
                  body: JSON.stringify({
                    username: userForm.username,
                    full_name: userForm.full_name,
                    phone: userForm.phone,
                    role: userForm.role,
                    active: userForm.active,
                    password: userForm.password,
                    confirm_password: userForm.confirm_password,
                    create_employee: userForm.create_employee,
                    employee_position: userForm.employee_position.trim() || null,
                    employee_base_salary: userForm.employee_base_salary ? Number(userForm.employee_base_salary) : null,
                  }),
                });
              }
              setShowUserModal(false);
              await loadAll();
            } catch (err: unknown) {
              const txt = err instanceof Error ? err.message : 'Gagal menyimpan user';
              setUserModalErr(txt);
              setErrMsg(txt);
            }
          }}
          className="space-y-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Username *</label>
            <input
              required
              value={userForm.username}
              onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Lengkap</label>
            <input
              value={userForm.full_name}
              onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Role *</label>
              <select
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.slug}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">No. HP</label>
              <input
                value={userForm.phone}
                onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>
          <PasswordWithConfirm
            password={userForm.password}
            onPasswordChange={(val) => setUserForm({ ...userForm, password: val })}
            confirmPassword={userForm.confirm_password}
            onConfirmPasswordChange={(val) => setUserForm({ ...userForm, confirm_password: val })}
            passwordLabel={`Password ${editUserId ? '(kosongkan jika tidak diganti)' : '*'}`}
            confirmLabel={`Konfirmasi Password ${editUserId ? '(jika ganti password)' : '*'}`}
            passwordPlaceholder={
              editUserId ? 'Kosongkan jika password tetap' : 'Min. 8 karakter, huruf besar/kecil, angka & simbol'
            }
            required={!editUserId}
          />
          {userModalErr && (
            <div className="p-2.5 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
              {userModalErr}
            </div>
          )}
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={userForm.active}
              onChange={(e) => setUserForm({ ...userForm, active: e.target.checked })}
              className="rounded-xs accent-emerald-500"
            />
            Akun Aktif (diizinkan login)
          </label>
          {!editUserId && (
            <div className="rounded-xs bg-slate-950/70 border border-slate-800 p-3 space-y-2 text-xs">
              <label className="flex items-center gap-2 text-sky-300 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={userForm.create_employee}
                  onChange={(e) => setUserForm({ ...userForm, create_employee: e.target.checked })}
                  className="rounded-xs accent-sky-500"
                />
                Sekalian daftarkan sebagai karyawan Payroll
              </label>
              {userForm.create_employee && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Jabatan (opsional)</label>
                    <input
                      placeholder="Otomatis dari role"
                      value={userForm.employee_position}
                      onChange={(e) => setUserForm({ ...userForm, employee_position: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-xs bg-slate-900 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Gaji Pokok (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      placeholder="0"
                      value={userForm.employee_base_salary}
                      onChange={(e) => setUserForm({ ...userForm, employee_base_salary: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-xs bg-slate-900 border border-slate-700 font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowUserModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan User
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL TAMBAH / EDIT ROLE */}
      <Modal
        open={showRoleModal}
        onClose={() => setShowRoleModal(false)}
        title={editRoleId ? 'Edit Role' : 'Tambah Role Baru'}
        subtitle="Setelah role dibuat, atur izin akses menunya di tab Role Matrix."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              if (editRoleId) {
                await api(`/api/rbac/roles/${editRoleId}`, {
                  method: 'PUT',
                  body: JSON.stringify(roleForm),
                });
              } else {
                await api('/api/rbac/roles', {
                  method: 'POST',
                  body: JSON.stringify(roleForm),
                });
              }
              setShowRoleModal(false);
              await loadAll();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan role');
            }
          }}
          className="space-y-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Role *</label>
            <input
              required
              placeholder="mis. Supervisor NOC / Kolektor Lapangan"
              value={roleForm.name}
              onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          {!editRoleId && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Slug Role (opsional)</label>
              <input
                placeholder="mis. kolektor (otomatis jika kosong)"
                value={roleForm.slug}
                onChange={(e) => setRoleForm({ ...roleForm, slug: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
          )}
          <div>
            <label className="block text-xs text-slate-400 mb-1">Deskripsi</label>
            <input
              placeholder="Tugas & cakupan akses role ini"
              value={roleForm.description}
              onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowRoleModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Role
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL TAMBAH / EDIT MENU */}
      <Modal
        open={showMenuModal}
        onClose={() => setShowMenuModal(false)}
        title={editMenuId ? 'Edit Konfigurasi Menu' : 'Tambah Menu Baru'}
        subtitle="Perubahan nama, urutan, dan visibilitas menu langsung diterapkan di Sidebar."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              const selectedGrp = menuGroups.find((g) => String(g.id) === menuForm.group_id);
              const payload = {
                parent_id: menuForm.parent_id ? Number(menuForm.parent_id) : null,
                group_id: menuForm.group_id ? Number(menuForm.group_id) : null,
                code: menuForm.code,
                name: menuForm.name,
                group_name: selectedGrp?.name || menuForm.group_name,
                path_pattern: menuForm.path_pattern,
                icon_name: menuForm.icon_name,
                sort_order: Number(menuForm.sort_order) || 50,
                is_active: menuForm.is_active,
              };
              if (editMenuId) {
                await api(`/api/rbac/menus/${editMenuId}`, {
                  method: 'PUT',
                  body: JSON.stringify(payload),
                });
              } else {
                await api('/api/rbac/menus', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
              }
              setShowMenuModal(false);
              await loadAll();
              dispatch(fetchMyAuth());
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan menu');
            }
          }}
          className="space-y-3 text-sm"
        >
          {!editMenuId && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kode Menu Unik *</label>
              <input
                required
                placeholder="mis. custom_report"
                value={menuForm.code}
                onChange={(e) => setMenuForm({ ...menuForm, code: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
          )}
          <div>
            <label className="block text-xs text-slate-400 mb-1">Menu Induk / Parent (untuk Sub-Menu)</label>
            <select
              value={menuForm.parent_id}
              onChange={(e) => setMenuForm({ ...menuForm, parent_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="">-- Menu Utama (Top Level) --</option>
              {menus
                .filter((cand) => {
                  if (cand.id === editMenuId) return false;
                  if (menuForm.group_id) {
                    return String(cand.group_id ?? '') === menuForm.group_id;
                  }
                  return cand.group_name === menuForm.group_name;
                })
                .map((cand) => (
                  <option key={cand.id} value={cand.id}>
                    {cand.name} ({cand.code})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Tampilan Menu *</label>
            <input
              required
              value={menuForm.name}
              onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Grup Menu</label>
              <select
                value={menuForm.group_id}
                onChange={(e) => {
                  const nextGid = e.target.value;
                  const g = menuGroups.find((item) => String(item.id) === nextGid);
                  setMenuForm({
                    ...menuForm,
                    group_id: nextGid,
                    group_name: g?.name || menuForm.group_name,
                    parent_id: '',
                  });
                }}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                {menuGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.scope})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Urutan Tampil</label>
              <input
                type="number"
                value={menuForm.sort_order}
                onChange={(e) => setMenuForm({ ...menuForm, sort_order: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Route Path *</label>
              <input
                required
                disabled={menuForm.is_system}
                value={menuForm.path_pattern}
                onChange={(e) => setMenuForm({ ...menuForm, path_pattern: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Ikon</label>
              <select
                value={menuForm.icon_name}
                onChange={(e) => setMenuForm({ ...menuForm, icon_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                {ICON_OPTIONS.map((ic) => (
                  <option key={ic} value={ic}>
                    {ic}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={menuForm.is_active}
              onChange={(e) => setMenuForm({ ...menuForm, is_active: e.target.checked })}
              className="rounded-xs accent-sky-500"
            />
            Menu Aktif (ditampilkan di Sidebar jika diizinkan oleh Role Matrix)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowMenuModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Menu
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL TAMBAH / EDIT GRUP MENU */}
      <Modal
        open={showGroupModal}
        onClose={() => setShowGroupModal(false)}
        title={editGroupId ? 'Edit Grup Menu' : 'Tambah Grup Menu Baru'}
        subtitle="Kelompokkan menu sidebar secara bebas. Gunakan {router} pada nama grup untuk menyisipkan nama router aktif."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              const payload = {
                code: groupForm.code.trim() || undefined,
                name: groupForm.name.trim(),
                scope: groupForm.scope,
                sort_order: Number(groupForm.sort_order) || 10,
                is_collapsible: groupForm.is_collapsible,
                is_active: groupForm.is_active,
              };
              if (editGroupId) {
                await api(`/api/rbac/menu-groups/${editGroupId}`, {
                  method: 'PUT',
                  body: JSON.stringify(payload),
                });
                setMsg(`Grup "${payload.name}" berhasil diperbarui.`);
              } else {
                await api('/api/rbac/menu-groups', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                setMsg(`Grup "${payload.name}" berhasil ditambahkan.`);
              }
              setShowGroupModal(false);
              await loadAll();
              dispatch(fetchMyAuth());
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan grup menu');
            }
          }}
          className="space-y-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Tampilan Grup *</label>
            <input
              required
              placeholder="mis. NOC & Monitoring atau Operasional: {router}"
              value={groupForm.name}
              onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          {!editGroupId && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kode Grup (opsional)</label>
              <input
                placeholder="otomatis dari nama jika dikosongkan"
                value={groupForm.code}
                onChange={(e) => setGroupForm({ ...groupForm, code: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Scope Grup</label>
              <select
                value={groupForm.scope}
                onChange={(e) =>
                  setGroupForm({ ...groupForm, scope: e.target.value as 'global' | 'router' })
                }
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="global">Global (Selalu Tampil)</option>
                <option value="router">Router (Saat Router Dipilih)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Urutan Tampil</label>
              <input
                type="number"
                value={groupForm.sort_order}
                onChange={(e) => setGroupForm({ ...groupForm, sort_order: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={groupForm.is_collapsible}
              onChange={(e) => setGroupForm({ ...groupForm, is_collapsible: e.target.checked })}
              className="rounded-xs accent-sky-500"
            />
            Bisa dilipat (Collapsible) di Sidebar
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={groupForm.is_active}
              onChange={(e) => setGroupForm({ ...groupForm, is_active: e.target.checked })}
              className="rounded-xs accent-emerald-500"
            />
            Grup Aktif (nonaktifkan untuk menyembunyikan seluruh menu di grup ini)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowGroupModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-indigo-600 hover:bg-indigo-500 font-semibold cursor-pointer">
              Simpan Grup
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL HAPUS GRUP BERISI MENU */}
      <Modal
        open={Boolean(deleteGroupTarget)}
        onClose={() => setDeleteGroupTarget(null)}
        title={`Hapus Grup "${deleteGroupTarget?.name || ''}"`}
        subtitle="Grup ini masih memiliki menu. Pilih grup tujuan untuk memindahkan seluruh menu sebelum grup dihapus."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!deleteGroupTarget || !moveMenusToGroupId) return;
            setErrMsg(null);
            try {
              await api(
                `/api/rbac/menu-groups/${deleteGroupTarget.id}?move_to_group_id=${moveMenusToGroupId}`,
                { method: 'DELETE' },
              );
              setMsg(`Grup "${deleteGroupTarget.name}" dihapus dan seluruh menunya dipindahkan.`);
              setDeleteGroupTarget(null);
              await loadAll();
              dispatch(fetchMyAuth());
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus grup');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Pindahkan seluruh menu ke grup *</label>
            <select
              required
              value={moveMenusToGroupId}
              onChange={(e) => setMoveMenusToGroupId(e.target.value)}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {menuGroups
                .filter((g) => g.id !== deleteGroupTarget?.id)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.scope})
                  </option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setDeleteGroupTarget(null)}
              className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 font-semibold cursor-pointer"
            >
              Pindahkan &amp; Hapus Grup
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
