import type { UserRole } from '../constants/permissions.types';
import { type ApiMessageSuccessResponse, type ApiSuccessResponse } from './runtime.runtime';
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
export interface CurrentUserData extends ManagedUserRecord {
}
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
export declare const parseAuthenticatedUser: (value: unknown, path?: string) => AuthenticatedUser;
export declare const parseManagedUserRecord: (value: unknown, path?: string) => ManagedUserRecord;
export declare const parseLoginRequestPayload: (value: unknown, path?: string) => LoginRequestPayload;
/** 复用既有密码原字节与空值规则；未知字段包括username均不读取。 */
export declare const parseStandaloneLoginRequestPayload: (value: unknown, path?: string) => StandaloneLoginRequestPayload;
export declare const parseChangePasswordPayload: (value: unknown, path?: string) => ChangePasswordPayload;
export declare const parseUserListQuery: (value: unknown, path?: string) => UserListQuery;
export declare const parseCreateUserPayload: (value: unknown, path?: string) => CreateUserPayload;
export declare const parseUpdateUserPayload: (value: unknown, path?: string) => UpdateUserPayload;
export declare const parseLoginSuccessResponse: (value: unknown, path?: string) => LoginSuccessResponse;
export declare const parseCurrentUserSuccessResponse: (value: unknown, path?: string) => CurrentUserSuccessResponse;
export declare const parseRefreshTokenSuccessResponse: (value: unknown, path?: string) => RefreshTokenSuccessResponse;
export declare const parseUserListSuccessResponse: (value: unknown, path?: string) => UserListSuccessResponse;
export declare const parseUserMutationSuccessResponse: (value: unknown, path?: string) => UserMutationSuccessResponse;
export declare const parseChangePasswordSuccessResponse: (value: unknown, path?: string) => AuthMessageSuccessResponse;
export declare const parseLogoutSuccessResponse: (value: unknown, path?: string) => AuthMessageSuccessResponse;
export declare const parseDeleteUserSuccessResponse: (value: unknown, path?: string) => AuthMessageSuccessResponse;
