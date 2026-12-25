import { useAppSelector } from '../store';

export interface MenuPermissionFlags {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isPlatformAdmin: boolean;
  isAdmin: boolean;
  loaded: boolean;
}

/**
 * Checks the current user's effective CRUD permissions for a given menu `code`
 * (e.g. 'rbac', 'sessions', 'r_ppp', 'r_users', 'finance', 'olts', 'vlans').
 */
export function usePermission(menuCode: string): MenuPermissionFlags {
  const profile = useAppSelector((s) => s.auth.profile);

  if (!profile) {
    return {
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
      isPlatformAdmin: false,
      isAdmin: false,
      loaded: false,
    };
  }

  const isPlatformAdmin = Boolean(profile.is_platform_admin);
  const isRootSuperAdmin = isPlatformAdmin && profile.tenant?.id === 1;
  const isAdmin = profile.role === 'admin' || isRootSuperAdmin;

  if (isRootSuperAdmin) {
    return {
      canView: true,
      canCreate: true,
      canEdit: true,
      canDelete: true,
      isPlatformAdmin,
      isAdmin: true,
      loaded: true,
    };
  }

  const perm = (profile.permissions || []).find((p) => p.code === menuCode);
  return {
    canView: Boolean(perm?.can_view),
    canCreate: Boolean(perm?.can_create),
    canEdit: Boolean(perm?.can_edit),
    canDelete: Boolean(perm?.can_delete),
    isPlatformAdmin,
    isAdmin,
    loaded: true,
  };
}
