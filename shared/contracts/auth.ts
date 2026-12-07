import type { UserRole } from '../constants/permissions.ts';
import {
  parseArray,
  parseDateTimeString,
  parseEnum,
  parseIntegerInRange,
  parseMessageSuccessResponse,
  parseNonEmptyString,
  parseObject,
  parseOptionalText,
  parseOptionalValue,
  parsePositiveInteger,
  parseSuccessResponse,
  parseString,
  type ApiMessageSuccessResponse,
  type ApiSuccessResponse,
} from './runtime.ts';

// 密码是凭据原字节；仅拒绝空串，用户名等文本继续使用原trim规则。
const parsePasswordString = (value: unknown, path: string): string => {
  const password = parseString(value, path);
  if (password.length === 0) throw new Error(`${path} must be a non-empty string`);
  return password;
};

const USER_ROLES = ['admin', 'manager', 'staff'] as const;

const parseUserRole = (value: unknown, path: string): UserRole =>
  parseEnum(value, USER_ROLES, path);

const parsePermissions = (value: unknown, path: string): string[] =>
  Array.from(new Set(parseArray(value, parseNonEmptyString, path)));

const parseUserStatus = (value: unknown, path: string): number =>
  parseIntegerInRange(value, 0, 1, path);

export interface AuthenticatedUser {
  id: number;
  username: string;
  realName?: string;
  role: UserRole;
  permissions: string[];
}

export interface ManagedUserRecord extends AuthenticatedUser {
  status: number;
  createdAt: string;
  updatedAt?: string;
}

export interface LoginRequestPayload {
  username: string;
  password: string;
}

/** 单机登录只接收密码；账号身份由后端固定，不消费调用方提供的账号字段。 */
export interface StandaloneLoginRequestPayload {
  password: string;
}

export interface LoginSuccessData {
  token: string;
  user: AuthenticatedUser;
}

export interface CurrentUserData extends ManagedUserRecord {}

export interface RefreshTokenData {
  token: string;
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
}

export interface UserListQuery {
  page: number;
  pageSize: number;
  keyword?: string;
  role?: UserRole;
  status?: number;
}

export interface UserListData {
  list: ManagedUserRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateUserPayload {
  username: string;
  password: string;
  realName?: string;
  role: UserRole;
  permissions?: string[];
}

export interface UpdateUserPayload {
  realName?: string;
  role?: UserRole;
  status?: number;
  password?: string;
  permissions?: string[] | null;
}

export type LoginSuccessResponse = ApiSuccessResponse<LoginSuccessData>;
export type CurrentUserSuccessResponse = ApiSuccessResponse<CurrentUserData>;
export type RefreshTokenSuccessResponse = ApiSuccessResponse<RefreshTokenData>;
export type UserListSuccessResponse = ApiSuccessResponse<UserListData>;
export type UserMutationSuccessResponse = ApiSuccessResponse<ManagedUserRecord>;
export type AuthMessageSuccessResponse = ApiMessageSuccessResponse;

export const parseAuthenticatedUser = (
  value: unknown,
  path = 'user',
): AuthenticatedUser => {
  const record = parseObject(value, path);
  const realName = parseOptionalText(record.realName, `${path}.realName`);

  return {
    id: parsePositiveInteger(record.id, `${path}.id`),
    username: parseNonEmptyString(record.username, `${path}.username`),
    ...(realName !== undefined ? { realName } : {}),
    role: parseUserRole(record.role, `${path}.role`),
    permissions: parsePermissions(record.permissions, `${path}.permissions`),
  };
};

export const parseManagedUserRecord = (
  value: unknown,
  path = 'managedUser',
): ManagedUserRecord => {
  const record = parseObject(value, path);
  const base = parseAuthenticatedUser(record, path);
  const updatedAt = parseOptionalValue(
    record.updatedAt,
    parseDateTimeString,
    `${path}.updatedAt`,
  );

  return {
    ...base,
    status: parseUserStatus(record.status, `${path}.status`),
    createdAt: parseDateTimeString(record.createdAt, `${path}.createdAt`),
    ...(updatedAt !== undefined
      ? { updatedAt }
      : {}),
  };
};

export const parseLoginRequestPayload = (
  value: unknown,
  path = 'loginPayload',
): LoginRequestPayload => {
  const record = parseObject(value, path);

  return {
    username: parseNonEmptyString(record.username, `${path}.username`),
    password: parsePasswordString(record.password, `${path}.password`),
  };
};

/** 复用既有密码原字节与空值规则；未知字段包括username均不读取。 */
export const parseStandaloneLoginRequestPayload = (
  value: unknown,
  path = 'loginPayload',
): StandaloneLoginRequestPayload => {
  const record = parseObject(value, path);

  return {
    password: parsePasswordString(record.password, `${path}.password`),
  };
};

export const parseChangePasswordPayload = (
  value: unknown,
  path = 'changePasswordPayload',
): ChangePasswordPayload => {
  const record = parseObject(value, path);

  return {
    oldPassword: parsePasswordString(record.oldPassword, `${path}.oldPassword`),
    newPassword: parsePasswordString(record.newPassword, `${path}.newPassword`),
  };
};

export const parseUserListQuery = (
  value: unknown,
  path = 'userListQuery',
): UserListQuery => {
  const record = parseObject(value, path);
  const keyword = parseOptionalText(record.keyword, `${path}.keyword`);
  const role = parseOptionalValue(record.role, parseUserRole, `${path}.role`);
  const rawStatus = record.status;

  return {
    page:
      record.page === undefined || record.page === null || record.page === ''
        ? 1
        : parsePositiveInteger(record.page, `${path}.page`),
    pageSize:
      record.pageSize === undefined || record.pageSize === null || record.pageSize === ''
        ? 10
        : parsePositiveInteger(record.pageSize, `${path}.pageSize`),
    ...(keyword !== undefined ? { keyword } : {}),
    ...(role !== undefined ? { role } : {}),
    ...(rawStatus === undefined || rawStatus === null || rawStatus === ''
      ? {}
      : { status: parseUserStatus(rawStatus, `${path}.status`) }),
  };
};

export const parseCreateUserPayload = (
  value: unknown,
  path = 'createUserPayload',
): CreateUserPayload => {
  const record = parseObject(value, path);
  const realName = parseOptionalText(record.realName, `${path}.realName`);
  const permissions = parseOptionalValue(record.permissions, parsePermissions, `${path}.permissions`);

  return {
    username: parseNonEmptyString(record.username, `${path}.username`),
    password: parseNonEmptyString(record.password, `${path}.password`),
    role:
      record.role === undefined ? 'staff' : parseUserRole(record.role, `${path}.role`),
    ...(realName !== undefined ? { realName } : {}),
    ...(permissions !== undefined ? { permissions } : {}),
  };
};

export const parseUpdateUserPayload = (
  value: unknown,
  path = 'updateUserPayload',
): UpdateUserPayload => {
  const record = parseObject(value, path);
  const realName = parseOptionalValue(record.realName, parseNonEmptyString, `${path}.realName`);
  const role = parseOptionalValue(record.role, parseUserRole, `${path}.role`);
  const status = parseOptionalValue(record.status, parseUserStatus, `${path}.status`);
  const password = parseOptionalValue(record.password, parseNonEmptyString, `${path}.password`);
  const permissions =
    record.permissions === null
      ? null
      : parseOptionalValue(record.permissions, parsePermissions, `${path}.permissions`);

  return {
    ...(realName !== undefined ? { realName } : {}),
    ...(role !== undefined ? { role } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(password !== undefined ? { password } : {}),
    ...(record.permissions !== undefined ? { permissions } : {}),
  };
};

export const parseLoginSuccessResponse = (
  value: unknown,
  path = 'loginResponse',
): LoginSuccessResponse =>
  parseSuccessResponse(
    value,
    (data, dataPath) => {
      const record = parseObject(data, dataPath);
      return {
        token: parseNonEmptyString(record.token, `${dataPath}.token`),
        user: parseAuthenticatedUser(record.user, `${dataPath}.user`),
      };
    },
    path,
  );

export const parseCurrentUserSuccessResponse = (
  value: unknown,
  path = 'currentUserResponse',
): CurrentUserSuccessResponse => parseSuccessResponse(value, parseManagedUserRecord, path);

export const parseRefreshTokenSuccessResponse = (
  value: unknown,
  path = 'refreshTokenResponse',
): RefreshTokenSuccessResponse =>
  parseSuccessResponse(
    value,
    (data, dataPath) => {
      const record = parseObject(data, dataPath);
      return {
        token: parseNonEmptyString(record.token, `${dataPath}.token`),
      };
    },
    path,
  );

export const parseUserListSuccessResponse = (
  value: unknown,
  path = 'userListResponse',
): UserListSuccessResponse =>
  parseSuccessResponse(
    value,
    (data, dataPath) => {
      const record = parseObject(data, dataPath);
      return {
        list: parseArray(record.list, parseManagedUserRecord, `${dataPath}.list`),
        total: parseIntegerInRange(record.total, 0, Infinity, `${dataPath}.total`),
        page: parsePositiveInteger(record.page, `${dataPath}.page`),
        pageSize: parsePositiveInteger(record.pageSize, `${dataPath}.pageSize`),
      };
    },
    path,
  );

export const parseUserMutationSuccessResponse = (
  value: unknown,
  path = 'userMutationResponse',
): UserMutationSuccessResponse => parseSuccessResponse(value, parseManagedUserRecord, path);

export const parseChangePasswordSuccessResponse = (
  value: unknown,
  path = 'changePasswordResponse',
): AuthMessageSuccessResponse => parseMessageSuccessResponse(value, path);

export const parseLogoutSuccessResponse = (
  value: unknown,
  path = 'logoutResponse',
): AuthMessageSuccessResponse => parseMessageSuccessResponse(value, path);

export const parseDeleteUserSuccessResponse = (
  value: unknown,
  path = 'deleteUserResponse',
): AuthMessageSuccessResponse => parseMessageSuccessResponse(value, path);
