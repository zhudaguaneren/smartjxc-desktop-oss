export type UserRole = "admin" | "manager" | "staff";
type PermissionDefinition = {
    key: string;
    label: string;
    allowedRoles: UserRole[];
};
export type PermissionModuleDefinition = {
    key: string;
    label: string;
    desc: string;
    children: PermissionDefinition[];
};
export declare const ROLE_HIERARCHY: Record<UserRole, number>;
export declare const ROLE_LABELS: Record<UserRole, string>;
export declare const ROLE_OPTIONS: Array<{
    value: UserRole;
    label: string;
}>;
export declare const PERMISSION_MODULES: PermissionModuleDefinition[];
export declare const hasCustomPermissions: (permissions?: string[] | null) => permissions is string[];
export declare const getRolePermissions: (role: UserRole) => string[];
export declare const resolvePermissionSet: (role: UserRole, customPermissions?: string[] | null) => string[];
export declare const hasPermission: (role: UserRole, permission: string, customPermissions?: string[] | null) => boolean;
export {};
//# sourceMappingURL=permissions.types.d.ts.map