"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasPermission = exports.resolvePermissionSet = exports.getRolePermissions = exports.hasCustomPermissions = exports.PERMISSION_MODULES = exports.ROLE_OPTIONS = exports.ROLE_LABELS = exports.ROLE_HIERARCHY = void 0;
const ALL_ROLES = ["admin", "manager", "staff"];
const MANAGEMENT_ROLES = ["admin", "manager"];
const ADMIN_ONLY = ["admin"];
exports.ROLE_HIERARCHY = {
    staff: 1,
    manager: 2,
    admin: 3,
};
exports.ROLE_LABELS = {
    admin: "管理员",
    manager: "经理",
    staff: "员工",
};
exports.ROLE_OPTIONS = [
    { value: "admin", label: exports.ROLE_LABELS.admin },
    { value: "manager", label: exports.ROLE_LABELS.manager },
    { value: "staff", label: exports.ROLE_LABELS.staff },
];
exports.PERMISSION_MODULES = [
    {
        key: "dashboard",
        label: "仪表盘",
        desc: "系统概览",
        children: [
            { key: "dashboard:view", label: "查看仪表盘", allowedRoles: ALL_ROLES },
        ],
    },
    {
        key: "basic",
        label: "基础信息设置",
        desc: "商品、分类、客户、供应商管理",
        children: [
            { key: "products:view", label: "查看商品", allowedRoles: ALL_ROLES },
            { key: "products:create", label: "创建商品", allowedRoles: ALL_ROLES },
            { key: "products:edit", label: "编辑商品", allowedRoles: ALL_ROLES },
            {
                key: "products:delete",
                label: "删除商品",
                allowedRoles: MANAGEMENT_ROLES,
            },
            { key: "categories:view", label: "查看分类", allowedRoles: ALL_ROLES },
            { key: "categories:manage", label: "管理分类", allowedRoles: ALL_ROLES },
            { key: "customers:view", label: "查看客户", allowedRoles: ALL_ROLES },
            { key: "customers:manage", label: "管理客户", allowedRoles: ALL_ROLES },
            {
                key: "customers:price",
                label: "客户专属价格",
                allowedRoles: MANAGEMENT_ROLES,
            },
            { key: "suppliers:view", label: "查看供应商", allowedRoles: ALL_ROLES },
            { key: "suppliers:manage", label: "管理供应商", allowedRoles: ALL_ROLES },
        ],
    },
    {
        key: "purchase",
        label: "采购管理",
        desc: "采购订单、入库、退货",
        children: [
            { key: "purchases:view", label: "查看采购单", allowedRoles: ALL_ROLES },
            { key: "purchases:create", label: "创建采购单", allowedRoles: ALL_ROLES },
            { key: "purchases:edit", label: "编辑采购单", allowedRoles: ALL_ROLES },
            {
                key: "purchases:approve",
                label: "审核/确认入库",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "purchases:delete",
                label: "删除采购单",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "purchases:report",
                label: "查看采购报表",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "purchases:pay",
                label: "记录付款",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "purchases:return",
                label: "采购退货",
                allowedRoles: MANAGEMENT_ROLES,
            },
        ],
    },
    {
        key: "sales",
        label: "销售管理",
        desc: "销售订单、出库、退货",
        children: [
            { key: "sales:view", label: "查看销售单", allowedRoles: ALL_ROLES },
            { key: "sales:create", label: "创建销售单", allowedRoles: ALL_ROLES },
            { key: "sales:edit", label: "编辑/送货", allowedRoles: ALL_ROLES },
            {
                key: "sales:approve",
                label: "审核/确认出库",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "sales:delete",
                label: "删除销售单",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "sales:report",
                label: "查看销售报表",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "sales:receive",
                label: "记录收款",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "sales:return",
                label: "销售退货",
                allowedRoles: MANAGEMENT_ROLES,
            },
        ],
    },
    {
        key: "quotes",
        label: "报价管理",
        desc: "报价单管理",
        children: [
            { key: "quotes:view", label: "查看报价单", allowedRoles: ALL_ROLES },
            { key: "quotes:create", label: "创建报价单", allowedRoles: ALL_ROLES },
            { key: "quotes:edit", label: "编辑报价单", allowedRoles: ALL_ROLES },
            {
                key: "quotes:delete",
                label: "删除报价单",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "quotes:convert",
                label: "转换为销售单",
                allowedRoles: MANAGEMENT_ROLES,
            },
        ],
    },
    {
        key: "stock",
        label: "库存管理",
        desc: "库存查询、盘点、调拨",
        children: [
            { key: "stock:view", label: "查看库存/日志", allowedRoles: ALL_ROLES },
            { key: "stock:adjust", label: "库存调整/预警", allowedRoles: ALL_ROLES },
            { key: "stock:count", label: "库存盘点录入", allowedRoles: ALL_ROLES },
            {
                key: "stock:count:approve",
                label: "库存盘点复核入账",
                allowedRoles: MANAGEMENT_ROLES,
            },
        ],
    },
    {
        key: "finance",
        label: "财务管理",
        desc: "应收应付、流水记录",
        children: [
            {
                key: "finance:view",
                label: "查看财务",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "finance:manage",
                label: "管理财务(收付款)",
                allowedRoles: MANAGEMENT_ROLES,
            },
        ],
    },
    {
        key: "users",
        label: "用户管理",
        desc: "系统账户管理",
        children: [
            { key: "users:view", label: "查看用户", allowedRoles: MANAGEMENT_ROLES },
            {
                key: "users:manage",
                label: "管理用户",
                allowedRoles: MANAGEMENT_ROLES,
            },
        ],
    },
    {
        key: "settings",
        label: "系统设置",
        desc: "系统参数配置",
        children: [
            {
                key: "settings:view",
                label: "查看设置",
                allowedRoles: MANAGEMENT_ROLES,
            },
            {
                key: "settings:manage",
                label: "修改设置",
                allowedRoles: MANAGEMENT_ROLES,
            },
        ],
    },
    {
        key: "logs",
        label: "系统日志",
        desc: "操作日志查询",
        children: [
            { key: "logs:view", label: "查看日志", allowedRoles: MANAGEMENT_ROLES },
            { key: "logs:delete", label: "删除日志", allowedRoles: ADMIN_ONLY },
        ],
    },
    {
        key: "pending",
        label: "待办事项",
        desc: "分批销售待送事项",
        children: [
            { key: "pending:view", label: "查看待办事项", allowedRoles: ALL_ROLES },
        ],
    },
    {
        key: "database",
        label: "数据库管理",
        desc: "备份、还原、重置",
        children: [
            { key: "database:manage", label: "管理数据库", allowedRoles: ADMIN_ONLY },
        ],
    },
];
const DEFAULT_PERMISSION_ROLE_MAP = Object.freeze(Object.fromEntries(exports.PERMISSION_MODULES.flatMap((module) => module.children.map((permission) => [
    permission.key,
    [...permission.allowedRoles],
]))));
const DEFAULT_ROLE_PERMISSION_CACHE = Object.freeze(Object.fromEntries(ALL_ROLES.map((role) => [
    role,
    Object.freeze(exports.PERMISSION_MODULES.flatMap((module) => module.children
        .filter((permission) => permission.allowedRoles.includes(role))
        .map((permission) => permission.key))),
])));
const KNOWN_PERMISSION_KEYS = new Set(Object.keys(DEFAULT_PERMISSION_ROLE_MAP));
const normalizePermissions = (permissions) => Array.from(new Set(permissions.filter((permission) => typeof permission === "string" && permission.trim().length > 0)));
const sanitizePermissions = (permissions) => normalizePermissions(permissions).filter((permission) => KNOWN_PERMISSION_KEYS.has(permission));
const hasCustomPermissions = (permissions) => Array.isArray(permissions) && permissions.length > 0;
exports.hasCustomPermissions = hasCustomPermissions;
const getRolePermissions = (role) => [
    ...(DEFAULT_ROLE_PERMISSION_CACHE[role] || []),
];
exports.getRolePermissions = getRolePermissions;
const resolvePermissionSet = (role, customPermissions) => {
    const isAdminRole = exports.ROLE_HIERARCHY[role] === exports.ROLE_HIERARCHY.admin;
    if (isAdminRole) {
        return (0, exports.getRolePermissions)(role);
    }
    if (Array.isArray(customPermissions)) {
        return sanitizePermissions(customPermissions);
    }
    return (0, exports.getRolePermissions)(role);
};
exports.resolvePermissionSet = resolvePermissionSet;
const hasPermission = (role, permission, customPermissions) => {
    const isAdminRole = exports.ROLE_HIERARCHY[role] === exports.ROLE_HIERARCHY.admin;
    if (isAdminRole) {
        return true;
    }
    if (Array.isArray(customPermissions)) {
        return (0, exports.resolvePermissionSet)(role, customPermissions).includes(permission);
    }
    const allowedRoles = DEFAULT_PERMISSION_ROLE_MAP[permission];
    if (!allowedRoles) {
        return false;
    }
    return allowedRoles.includes(role);
};
exports.hasPermission = hasPermission;
//# sourceMappingURL=permissions.js.map