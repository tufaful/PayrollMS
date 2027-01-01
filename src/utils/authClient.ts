import {
  DEFAULT_ROLE_PERMISSIONS,
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  hasModulePermission,
  USER_ROLE_LABELS,
  type AuditLog,
  type AuthUser,
  type LoginHistoryEntry,
  type RoleDefinition,
  type RolePermissions,
  type UserRole,
  type UserSessionInfo,
} from '../shared/payrollEngine';

let memoryToken: string | null = null;
let reauthToken: string | null = null;
let reauthIssuedAtMs = 0;
let reauthExpiresAtMs = 0;
let unauthorizedHandler: (() => void) | null = null;
let reauthPromptHandler:
  | ((context: {actionLabel?: string; freshRequired?: boolean}) => Promise<{
      reauthToken: string;
      expiresAt: string;
    } | null>)
  | null = null;
let inFlightNonFreshReauthPromise: Promise<{
  reauthToken: string;
  expiresAt: string;
} | null> | null = null;
let reauthQueueTail: Promise<void> = Promise.resolve();

export function getAccessToken(): string | null {
  return memoryToken;
}

export function setAccessToken(token: string | null): void {
  memoryToken = token && token.trim() ? token.trim() : null;
}

export function clearAccessToken(): void {
  memoryToken = null;
  clearReauthToken();
}

export function setReauthToken(token: string | null, expiresAt?: string): void {
  if (!token || !token.trim()) {
    reauthToken = null;
    reauthIssuedAtMs = 0;
    reauthExpiresAtMs = 0;
    return;
  }
  reauthToken = token.trim();
  reauthIssuedAtMs = Date.now();
  const parsedExp = expiresAt ? Date.parse(expiresAt) : NaN;
  reauthExpiresAtMs = Number.isFinite(parsedExp) ? parsedExp : Date.now() + 5 * 60 * 1000;
}

export function clearReauthToken(): void {
  reauthToken = null;
  reauthIssuedAtMs = 0;
  reauthExpiresAtMs = 0;
}

export function getValidReauthToken(freshRequired = false): string | null {
  if (!reauthToken) return null;
  const now = Date.now();
  if (now >= reauthExpiresAtMs - 2000) {
    clearReauthToken();
    return null;
  }
  if (freshRequired && now - reauthIssuedAtMs > 60_000) {
    return null;
  }
  return reauthToken;
}

export function installReauthPromptHandler(
  handler: (context: {actionLabel?: string; freshRequired?: boolean}) => Promise<{
    reauthToken: string;
    expiresAt: string;
  } | null>
): () => void {
  reauthPromptHandler = handler;
  return () => {
    if (reauthPromptHandler === handler) {
      reauthPromptHandler = null;
    }
  };
}

async function requestReauthViaPrompt(context: {
  actionLabel?: string;
  freshRequired?: boolean;
}): Promise<{reauthToken: string; expiresAt: string} | null> {
  const handler = reauthPromptHandler;
  if (!handler) return null;
  const fresh = Boolean(context.freshRequired);

  if (!fresh && inFlightNonFreshReauthPromise) {
    return inFlightNonFreshReauthPromise;
  }

  const runTask = async (): Promise<{reauthToken: string; expiresAt: string} | null> => {
    const activeHandler = reauthPromptHandler;
    if (!activeHandler) return null;
    if (!fresh) {
      const existing = getValidReauthToken(false);
      if (existing) {
        return {
          reauthToken: existing,
          expiresAt: new Date(reauthExpiresAtMs).toISOString(),
        };
      }
    }
    const result = await activeHandler({
      actionLabel: context.actionLabel,
      freshRequired: fresh,
    });
    if (result?.reauthToken) {
      setReauthToken(result.reauthToken, result.expiresAt);
    }
    return result;
  };

  let prevTailResolve!: () => void;
  const nextTail = new Promise<void>((res) => {
    prevTailResolve = res;
  });
  const waitForPrev = reauthQueueTail;
  reauthQueueTail = nextTail;

  let taskPromise: Promise<{reauthToken: string; expiresAt: string} | null> | null = null;
  taskPromise = (async () => {
    await waitForPrev;
    try {
      return await runTask();
    } finally {
      if (!fresh && taskPromise && inFlightNonFreshReauthPromise === taskPromise) {
        inFlightNonFreshReauthPromise = null;
      }
      prevTailResolve();
    }
  })();

  if (!fresh) {
    inFlightNonFreshReauthPromise = taskPromise;
  }
  return taskPromise;
}

export async function ensureReauthenticated(options?: {
  actionLabel?: string;
  freshRequired?: boolean;
}): Promise<boolean> {
  if (getValidReauthToken(Boolean(options?.freshRequired))) {
    return true;
  }
  const result = await requestReauthViaPrompt({
    actionLabel: options?.actionLabel,
    freshRequired: Boolean(options?.freshRequired),
  });
  return Boolean(result?.reauthToken);
}

const PUBLIC_AUTH_PATHS = new Set([
  '/api/health',
  '/api/auth/status',
  '/api/auth/session',
  '/api/auth/setup-admin',
  '/api/auth/login',
  '/api/auth/login/2fa',
  '/api/auth/forgot-password/verify-2fa',
  '/api/auth/forgot-password/reset',
]);

function resolveSameOriginApiPath(input: RequestInfo | URL): string | null {
  try {
    if (typeof input === 'string') {
      if (input.startsWith('/api/')) return input.split('?')[0];
      const u = new URL(input, window.location.origin);
      if (u.origin === window.location.origin && u.pathname.startsWith('/api/')) {
        return u.pathname;
      }
      return null;
    }
    if (input instanceof URL) {
      if (input.origin === window.location.origin && input.pathname.startsWith('/api/')) {
        return input.pathname;
      }
      return null;
    }
    const u = new URL(input.url, window.location.origin);
    if (u.origin === window.location.origin && u.pathname.startsWith('/api/')) {
      return u.pathname;
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const apiPath = resolveSameOriginApiPath(input);
  if (!apiPath) {
    return window.fetch(input, init);
  }

  const token = memoryToken;
  const buildInit = (overrideReauth?: string | null): RequestInit => {
    const nextInit: RequestInit = init ? {...init} : {};
    const headers = new Headers(
      nextInit.headers || (input instanceof Request ? input.headers : undefined)
    );
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (!headers.has('X-Requested-With')) {
      headers.set('X-Requested-With', 'XMLHttpRequest');
    }
    const currentReauth = overrideReauth ?? getValidReauthToken(false);
    if (currentReauth && !headers.has('X-Reauth-Token')) {
      headers.set('X-Reauth-Token', currentReauth);
    }
    nextInit.headers = headers;
    if (!nextInit.credentials) {
      nextInit.credentials = 'same-origin';
    }
    return nextInit;
  };

  const response = await window.fetch(input, buildInit());

  if (response.status === 401 && !PUBLIC_AUTH_PATHS.has(apiPath)) {
    clearAccessToken();
    unauthorizedHandler?.();
    return response;
  }

  if (response.status === 403 && !PUBLIC_AUTH_PATHS.has(apiPath) && reauthPromptHandler) {
    try {
      const cloned = response.clone();
      const bodyData = (await cloned.json()) as {code?: string; freshRequired?: boolean};
      if (bodyData?.code === 'REAUTH_REQUIRED') {
        clearReauthToken();
        const promptResult = await requestReauthViaPrompt({
          freshRequired: Boolean(bodyData.freshRequired),
        });
        if (!promptResult?.reauthToken) {
          return response;
        }
        const retryResponse = await window.fetch(input, buildInit(promptResult.reauthToken));
        if (retryResponse.status === 401) {
          clearAccessToken();
          unauthorizedHandler?.();
        }
        return retryResponse;
      }
    } catch {
      // Non-JSON 403 response; fall through cleanly
    }
  }

  return response;
}

export function installApiAuthFetch(onUnauthorized: () => void): () => void {
  unauthorizedHandler = onUnauthorized;
  return () => {
    if (unauthorizedHandler === onUnauthorized) {
      unauthorizedHandler = null;
    }
  };
}

export interface PasswordStrengthResult {
  valid: boolean;
  hasMinLength: boolean;
  hasMaxLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  errorEn: string;
  errorBn: string;
}

export function checkPasswordStrength(password: string): PasswordStrengthResult {
  const hasMinLength = password.length >= 8;
  const hasMaxLength = password.length <= 128;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);

  if (!hasMinLength || !hasMaxLength) {
    return {
      valid: false,
      hasMinLength,
      hasMaxLength,
      hasLetter,
      hasNumber,
      errorEn: 'Password must be 8–128 characters long.',
      errorBn: 'পাসওয়ার্ড ৮ থেকে ১২৮ অক্ষরের মধ্যে হতে হবে।',
    };
  }
  if (!hasLetter || !hasNumber) {
    return {
      valid: false,
      hasMinLength,
      hasMaxLength,
      hasLetter,
      hasNumber,
      errorEn: 'Password must include at least one letter and one number.',
      errorBn: 'পাসওয়ার্ডে অন্তত একটি ইংরেজি অক্ষর (A-Z) ও একটি সংখ্যা (0-9) থাকতে হবে।',
    };
  }
  return {
    valid: true,
    hasMinLength,
    hasMaxLength,
    hasLetter,
    hasNumber,
    errorEn: '',
    errorBn: '',
  };
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  language: 'en' | 'bn';
  factoryName: string;
}

export interface AuthSuccessResponse {
  token: string;
  user: AuthUser;
  usedRecoveryCode?: boolean;
}

export interface TwoFactorChallengeResponse {
  requires2fa: true;
  challengeToken: string;
  username: string;
  backupCodesRemaining: number;
}

export type LoginResponse =
  | (AuthSuccessResponse & {requires2fa?: false})
  | TwoFactorChallengeResponse;

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await apiFetch('/api/auth/status');
  const data = (await res.json()) as AuthStatusResponse & {error?: string};
  if (!res.ok) {
    throw new Error(data.error || 'Failed to check authentication status.');
  }
  return data;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const res = await apiFetch('/api/auth/me');
  const data = (await res.json()) as {user?: AuthUser; error?: string};
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Failed to load current user.');
  }
  return data.user;
}

/**
 * Checks for an active HttpOnly session cookie on initial page load without
 * triggering the global 401 sign-out handler if the user is not signed in.
 */
export async function tryRestoreSession(): Promise<AuthUser | null> {
  try {
    const res = await window.fetch('/api/auth/session', {
      credentials: 'same-origin',
      headers: {'X-Requested-With': 'XMLHttpRequest'},
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {authenticated?: boolean; user?: AuthUser | null};
    return data?.authenticated && data?.user ? data.user : null;
  } catch {
    return null;
  }
}

export async function setupInitialAdmin(payload: {
  username: string;
  displayName: string;
  password: string;
}): Promise<AuthSuccessResponse> {
  const res = await apiFetch('/api/auth/setup-admin', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as AuthSuccessResponse & {error?: string};
  if (!res.ok) {
    throw new Error(data.error || 'Failed to complete initial admin setup.');
  }
  setAccessToken(data.token);
  return data;
}

export async function loginWithPassword(payload: {
  username: string;
  password: string;
}): Promise<LoginResponse> {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as LoginResponse & {error?: string};
  if (!res.ok) {
    throw new Error(data.error || 'Invalid credentials.');
  }
  if ('token' in data && data.token) {
    setAccessToken(data.token);
  }
  return data;
}

export async function verifyTwoFactorLogin(payload: {
  challengeToken: string;
  code: string;
  isRecoveryCode?: boolean;
}): Promise<AuthSuccessResponse> {
  const res = await apiFetch('/api/auth/login/2fa', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as AuthSuccessResponse & {error?: string};
  if (!res.ok) {
    throw new Error(data.error || 'Invalid verification code.');
  }
  setAccessToken(data.token);
  return data;
}

export async function reauthenticateSession(payload: {
  password: string;
  code?: string;
}): Promise<{reauthToken: string; expiresAt: string; ttlMs: number}> {
  const res = await apiFetch('/api/auth/reauthenticate', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    reauthToken?: string;
    expiresAt?: string;
    ttlMs?: number;
    error?: string;
  };
  if (!res.ok || !data.reauthToken) {
    throw new Error(data.error || 'Verification failed.');
  }
  setReauthToken(data.reauthToken, data.expiresAt);
  return {
    reauthToken: data.reauthToken,
    expiresAt: data.expiresAt || '',
    ttlMs: data.ttlMs || 300_000,
  };
}

export async function requestTotpSetup(): Promise<{
  secret: string;
  otpauthUri: string;
  setupToken: string;
}> {
  const res = await apiFetch('/api/auth/2fa/setup', {method: 'POST'});
  return parseApiJson<{secret: string; otpauthUri: string; setupToken: string}>(
    res,
    'Failed to initialize 2FA setup.'
  );
}

export async function enableTotp(payload: {
  setupToken: string;
  code: string;
  currentPassword: string;
}): Promise<{user: AuthUser; backupCodes: string[]}> {
  const res = await apiFetch('/api/auth/2fa/verify-enable', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{user: AuthUser; backupCodes: string[]}>(res, 'Failed to enable 2FA.');
}

export async function disableTotp(payload: {
  currentPassword: string;
  code: string;
}): Promise<{user: AuthUser}> {
  const res = await apiFetch('/api/auth/2fa/disable', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{user: AuthUser}>(res, 'Failed to disable 2FA.');
}

export async function regenerateTotpBackupCodes(payload: {
  currentPassword: string;
  code: string;
}): Promise<{user: AuthUser; backupCodes: string[]}> {
  const res = await apiFetch('/api/auth/2fa/regenerate-codes', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{user: AuthUser; backupCodes: string[]}>(
    res,
    'Failed to regenerate backup codes.'
  );
}

export async function resetUserTwoFactor(id: number): Promise<AuthUser[]> {
  const res = await apiFetch(`/api/users/${id}/reset-2fa`, {method: 'POST'});
  const data = await parseApiJson<{users: AuthUser[]}>(res, 'Failed to reset user 2FA.');
  return data.users || [];
}

export async function logoutCurrentSession(reason: 'user' | 'idle' = 'user'): Promise<void> {
  if (!memoryToken) {
    clearReauthToken();
    return;
  }
  try {
    await apiFetch('/api/auth/logout', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({reason}),
    });
  } catch {
    // Best-effort server revocation
  } finally {
    clearAccessToken();
  }
}

export function resolveEffectivePermissions(
  userOrRole: AuthUser | UserRole | null | undefined
): RolePermissions {
  if (!userOrRole) return {...EMPTY_PERMISSIONS, dashboard: 'none'};
  if (typeof userOrRole === 'object') {
    if (userOrRole.role === 'admin') return {...FULL_ADMIN_PERMISSIONS};
    return userOrRole.permissions || {...EMPTY_PERMISSIONS};
  }
  if (userOrRole === 'admin') return {...FULL_ADMIN_PERMISSIONS};
  if (userOrRole === 'hr') return {...DEFAULT_ROLE_PERMISSIONS.hr};
  if (userOrRole === 'accounts') return {...DEFAULT_ROLE_PERMISSIONS.accounts};
  return {...EMPTY_PERMISSIONS};
}

export function getRoleDisplayLabel(
  userOrRole: AuthUser | UserRole | null | undefined,
  isEn: boolean
): string {
  if (!userOrRole) return '';
  if (typeof userOrRole === 'object') {
    if (isEn && userOrRole.roleNameEn) return userOrRole.roleNameEn;
    if (!isEn && userOrRole.roleNameBn) return userOrRole.roleNameBn;
    const preset = USER_ROLE_LABELS[userOrRole.role];
    if (preset) return isEn ? preset.en : preset.bn;
    return userOrRole.role;
  }
  const preset = USER_ROLE_LABELS[userOrRole];
  if (preset) return isEn ? preset.en : preset.bn;
  return userOrRole;
}

export function canAccessNavTab(
  userOrRole: AuthUser | UserRole | null | undefined,
  tab: string
): boolean {
  if (!userOrRole) return false;
  const roleSlug = typeof userOrRole === 'object' ? userOrRole.role : userOrRole;
  if (roleSlug === 'admin') return true;
  const perms = resolveEffectivePermissions(userOrRole);

  switch (tab) {
    case 'dashboard':
      return hasModulePermission(perms, 'dashboard', 'view');
    case 'employees':
      return hasModulePermission(perms, 'employees', 'view');
    case 'attendance':
      return hasModulePermission(perms, 'attendance', 'view');
    case 'roster':
      return (
        hasModulePermission(perms, 'attendance', 'view') ||
        hasModulePermission(perms, 'organization', 'manage')
      );
    case 'leaves':
      return hasModulePermission(perms, 'leaves', 'view');
    case 'ot':
      return hasModulePermission(perms, 'overtime', 'view');
    case 'bonus':
      return hasModulePermission(perms, 'bonus', 'view');
    case 'loans':
      return hasModulePermission(perms, 'loans', 'view');
    case 'increments':
      return hasModulePermission(perms, 'increments', 'view');
    case 'settlements':
      return hasModulePermission(perms, 'settlements', 'view');
    case 'adjustments':
    case 'pf-tax':
    case 'disbursement':
      return (
        hasModulePermission(perms, 'payroll', 'view') ||
        hasModulePermission(perms, 'reports', 'view')
      );
    case 'salary-sheet':
    case 'salary-slip':
      return hasModulePermission(perms, 'payroll', 'view');
    case 'reports':
      return hasModulePermission(perms, 'reports', 'view');
    case 'settings':
      return (
        hasModulePermission(perms, 'system', 'manage') ||
        hasModulePermission(perms, 'users_security', 'manage') ||
        hasModulePermission(perms, 'organization', 'manage') ||
        hasModulePermission(perms, 'payroll', 'manage')
      );
    case 'backup':
      return hasModulePermission(perms, 'backup', 'manage');
    default:
      return false;
  }
}

export function canAccessSettingsTab(
  userOrRole: AuthUser | UserRole | null | undefined,
  subTab: string
): boolean {
  if (!userOrRole) return false;
  const roleSlug = typeof userOrRole === 'object' ? userOrRole.role : userOrRole;
  if (roleSlug === 'admin') return true;
  const perms = resolveEffectivePermissions(userOrRole);

  switch (subTab) {
    case 'general':
    case 'payroll-defaults':
      return hasModulePermission(perms, 'system', 'manage');
    case 'users':
      return hasModulePermission(perms, 'users_security', 'manage');
    case 'monthly':
    case 'grades':
    case 'banking':
      return hasModulePermission(perms, 'payroll', 'manage') || (subTab === 'banking' && hasModulePermission(perms, 'system', 'manage'));
    case 'shifts':
    case 'departments':
    case 'designations':
      return hasModulePermission(perms, 'organization', 'manage');
    default:
      return false;
  }
}

export function getFirstAllowedSettingsTab(
  userOrRole: AuthUser | UserRole | null | undefined
): 'general' | 'payroll-defaults' | 'monthly' | 'shifts' | 'departments' | 'designations' | 'grades' | 'banking' | 'users' {
  const ordered: Array<
    'general' | 'payroll-defaults' | 'monthly' | 'shifts' | 'departments' | 'designations' | 'grades' | 'banking' | 'users'
  > = ['general', 'payroll-defaults', 'monthly', 'shifts', 'departments', 'designations', 'grades', 'banking', 'users'];
  for (const tab of ordered) {
    if (canAccessSettingsTab(userOrRole, tab)) return tab;
  }
  return 'general';
}

export function getFirstAllowedNavTab(
  userOrRole: AuthUser | UserRole | null | undefined
):
  | 'dashboard'
  | 'employees'
  | 'attendance'
  | 'roster'
  | 'leaves'
  | 'ot'
  | 'bonus'
  | 'loans'
  | 'adjustments'
  | 'pf-tax'
  | 'disbursement'
  | 'salary-sheet'
  | 'salary-slip'
  | 'increments'
  | 'settlements'
  | 'reports'
  | 'settings'
  | 'backup' {
  const ordered: Array<
    | 'dashboard'
    | 'employees'
    | 'attendance'
    | 'roster'
    | 'leaves'
    | 'ot'
    | 'bonus'
    | 'loans'
    | 'adjustments'
    | 'pf-tax'
    | 'disbursement'
    | 'salary-sheet'
    | 'salary-slip'
    | 'increments'
    | 'settlements'
    | 'reports'
    | 'settings'
    | 'backup'
  > = [
    'dashboard',
    'employees',
    'attendance',
    'roster',
    'leaves',
    'ot',
    'bonus',
    'loans',
    'adjustments',
    'pf-tax',
    'disbursement',
    'salary-sheet',
    'salary-slip',
    'increments',
    'settlements',
    'reports',
    'settings',
    'backup',
  ];
  for (const tab of ordered) {
    if (canAccessNavTab(userOrRole, tab)) return tab;
  }
  return 'dashboard';
}

async function parseApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  const data = (await res.json()) as T & {error?: string};
  if (!res.ok) {
    throw new Error(data.error || fallbackError);
  }
  return data;
}

export async function fetchRoles(): Promise<RoleDefinition[]> {
  const res = await apiFetch('/api/roles');
  const data = await parseApiJson<{roles: RoleDefinition[]}>(res, 'Failed to load roles.');
  return data.roles || [];
}

export async function createRole(payload: {
  slug?: string;
  nameEn: string;
  nameBn: string;
  descriptionEn?: string;
  descriptionBn?: string;
  permissions: RolePermissions;
}): Promise<{role: RoleDefinition; roles: RoleDefinition[]}> {
  const res = await apiFetch('/api/roles', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{role: RoleDefinition; roles: RoleDefinition[]}>(res, 'Failed to create role.');
}

export async function updateRole(
  id: number,
  payload: {
    nameEn?: string;
    nameBn?: string;
    descriptionEn?: string;
    descriptionBn?: string;
    permissions?: RolePermissions;
  }
): Promise<{role: RoleDefinition; roles: RoleDefinition[]}> {
  const res = await apiFetch(`/api/roles/${id}`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{role: RoleDefinition; roles: RoleDefinition[]}>(res, 'Failed to update role.');
}

export async function deleteRole(id: number): Promise<RoleDefinition[]> {
  const res = await apiFetch(`/api/roles/${id}`, {method: 'DELETE'});
  const data = await parseApiJson<{roles: RoleDefinition[]}>(res, 'Failed to delete role.');
  return data.roles || [];
}

export async function fetchUsersAndRoles(): Promise<{users: AuthUser[]; roles: RoleDefinition[]}> {
  const res = await apiFetch('/api/users');
  return parseApiJson<{users: AuthUser[]; roles: RoleDefinition[]}>(res, 'Failed to load users.');
}

export async function createUserAccount(payload: {
  username: string;
  displayName: string;
  role: string;
  password: string;
  isActive: boolean;
  allowedDepartments: string[];
  mustChangePassword?: boolean;
}): Promise<{user: AuthUser | null; users: AuthUser[]}> {
  const res = await apiFetch('/api/users', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{user: AuthUser | null; users: AuthUser[]}>(res, 'Failed to create user.');
}

export async function updateUserAccount(
  id: number,
  payload: {
    displayName?: string;
    role?: string;
    password?: string;
    isActive?: boolean;
    allowedDepartments?: string[];
    mustChangePassword?: boolean;
  }
): Promise<{user: AuthUser | null; users: AuthUser[]}> {
  const res = await apiFetch(`/api/users/${id}`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{user: AuthUser | null; users: AuthUser[]}>(res, 'Failed to update user.');
}

export async function toggleUserStatus(id: number): Promise<AuthUser[]> {
  const res = await apiFetch(`/api/users/${id}/toggle-status`, {method: 'POST'});
  const data = await parseApiJson<{users: AuthUser[]}>(res, 'Failed to change user status.');
  return data.users || [];
}

export async function unlockUserAccount(id: number): Promise<AuthUser[]> {
  const res = await apiFetch(`/api/users/${id}/unlock`, {method: 'POST'});
  const data = await parseApiJson<{users: AuthUser[]}>(res, 'Failed to unlock user account.');
  return data.users || [];
}

export async function forceUserPasswordReset(
  id: number,
  tempPassword?: string
): Promise<AuthUser[]> {
  const res = await apiFetch(`/api/users/${id}/force-password-reset`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(tempPassword ? {tempPassword} : {}),
  });
  const data = await parseApiJson<{users: AuthUser[]}>(res, 'Failed to force password reset.');
  return data.users || [];
}

export async function revokeUserSessions(
  id: number
): Promise<{revokedCount: number; sessions: UserSessionInfo[]}> {
  const res = await apiFetch(`/api/users/${id}/revoke-sessions`, {method: 'POST'});
  return parseApiJson<{revokedCount: number; sessions: UserSessionInfo[]}>(
    res,
    'Failed to revoke user sessions.'
  );
}

export async function deleteUserAccount(id: number): Promise<AuthUser[]> {
  const res = await apiFetch(`/api/users/${id}`, {method: 'DELETE'});
  const data = await parseApiJson<{users: AuthUser[]}>(res, 'Failed to delete user.');
  return data.users || [];
}

export async function fetchActiveSessions(): Promise<UserSessionInfo[]> {
  const res = await apiFetch('/api/sessions');
  const data = await parseApiJson<{sessions: UserSessionInfo[]}>(res, 'Failed to load sessions.');
  return data.sessions || [];
}

export async function revokeSessionById(jti: string): Promise<UserSessionInfo[]> {
  const res = await apiFetch(`/api/sessions/${encodeURIComponent(jti)}`, {method: 'DELETE'});
  const data = await parseApiJson<{sessions: UserSessionInfo[]}>(res, 'Failed to revoke session.');
  return data.sessions || [];
}

export async function revokeOtherSessions(): Promise<{
  revokedCount: number;
  sessions: UserSessionInfo[];
}> {
  const res = await apiFetch('/api/sessions/revoke-other', {method: 'POST'});
  return parseApiJson<{revokedCount: number; sessions: UserSessionInfo[]}>(
    res,
    'Failed to revoke other active sessions.'
  );
}

export async function fetchSecurityLogs(params?: {
  limit?: number;
  userId?: number;
  username?: string;
}): Promise<{
  loginHistory: LoginHistoryEntry[];
  securityAuditLogs: AuditLog[];
}> {
  const query = new URLSearchParams();
  if (params?.limit && params.limit > 0) query.set('limit', String(Math.floor(params.limit)));
  if (params?.userId && params.userId > 0) query.set('userId', String(Math.floor(params.userId)));
  if (params?.username?.trim()) query.set('username', params.username.trim());
  const qs = query.toString();
  const res = await apiFetch(qs ? `/api/security/logs?${qs}` : '/api/security/logs');
  return parseApiJson<{loginHistory: LoginHistoryEntry[]; securityAuditLogs: AuditLog[]}>(
    res,
    'Failed to load security logs.'
  );
}

export async function verifyForgotPassword2fa(payload: {
  username: string;
  code: string;
  isRecoveryCode?: boolean;
}): Promise<{
  resetToken: string;
  username: string;
  usedRecoveryCode?: boolean;
  backupCodesRemaining?: number;
}> {
  const res = await apiFetch('/api/auth/forgot-password/verify-2fa', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{
    resetToken: string;
    username: string;
    usedRecoveryCode?: boolean;
    backupCodesRemaining?: number;
  }>(res, 'Failed to verify 2FA code.');
}

export async function completeForgotPasswordReset(payload: {
  resetToken: string;
  newPassword: string;
}): Promise<{success: boolean}> {
  const res = await apiFetch('/api/auth/forgot-password/reset', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  return parseApiJson<{success: boolean}>(res, 'Failed to reset password.');
}
