"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseDeleteUserSuccessResponse = exports.parseLogoutSuccessResponse = exports.parseChangePasswordSuccessResponse = exports.parseUserMutationSuccessResponse = exports.parseUserListSuccessResponse = exports.parseRefreshTokenSuccessResponse = exports.parseCurrentUserSuccessResponse = exports.parseLoginSuccessResponse = exports.parseUpdateUserPayload = exports.parseCreateUserPayload = exports.parseUserListQuery = exports.parseChangePasswordPayload = exports.parseStandaloneLoginRequestPayload = exports.parseLoginRequestPayload = exports.parseManagedUserRecord = exports.parseAuthenticatedUser = void 0;
const runtime_ts_1 = require("./runtime.runtime.js");
// 密码是凭据原字节；仅拒绝空串，用户名等文本继续使用原trim规则。
const parsePasswordString = (value, path) => {
    const password = (0, runtime_ts_1.parseString)(value, path);
    if (password.length === 0) throw new Error(`${path} must be a non-empty string`);
    return password;
};
const USER_ROLES = ['admin', 'manager', 'staff'];
const parseUserRole = (value, path) => (0, runtime_ts_1.parseEnum)(value, USER_ROLES, path);
const parsePermissions = (value, path) => Array.from(new Set((0, runtime_ts_1.parseArray)(value, runtime_ts_1.parseNonEmptyString, path)));
const parseUserStatus = (value, path) => (0, runtime_ts_1.parseIntegerInRange)(value, 0, 1, path);
const parseAuthenticatedUser = (value, path = 'user') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    const realName = (0, runtime_ts_1.parseOptionalText)(record.realName, `${path}.realName`);
    return {
        id: (0, runtime_ts_1.parsePositiveInteger)(record.id, `${path}.id`),
        username: (0, runtime_ts_1.parseNonEmptyString)(record.username, `${path}.username`),
        ...(realName !== undefined ? { realName } : {}),
        role: parseUserRole(record.role, `${path}.role`),
        permissions: parsePermissions(record.permissions, `${path}.permissions`),
    };
};
exports.parseAuthenticatedUser = parseAuthenticatedUser;
const parseManagedUserRecord = (value, path = 'managedUser') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    const base = (0, exports.parseAuthenticatedUser)(record, path);
    const updatedAt = (0, runtime_ts_1.parseOptionalValue)(record.updatedAt, runtime_ts_1.parseDateTimeString, `${path}.updatedAt`);
    return {
        ...base,
        status: parseUserStatus(record.status, `${path}.status`),
        createdAt: (0, runtime_ts_1.parseDateTimeString)(record.createdAt, `${path}.createdAt`),
        ...(updatedAt !== undefined
            ? { updatedAt }
            : {}),
    };
};
exports.parseManagedUserRecord = parseManagedUserRecord;
const parseLoginRequestPayload = (value, path = 'loginPayload') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    return {
        username: (0, runtime_ts_1.parseNonEmptyString)(record.username, `${path}.username`),
        password: parsePasswordString(record.password, `${path}.password`),
    };
};
exports.parseLoginRequestPayload = parseLoginRequestPayload;
/** 复用既有密码原字节与空值规则；未知字段包括username均不读取。 */
const parseStandaloneLoginRequestPayload = (value, path = 'loginPayload') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    return {
        password: parsePasswordString(record.password, `${path}.password`),
    };
};
exports.parseStandaloneLoginRequestPayload = parseStandaloneLoginRequestPayload;
const parseChangePasswordPayload = (value, path = 'changePasswordPayload') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    return {
        oldPassword: parsePasswordString(record.oldPassword, `${path}.oldPassword`),
        newPassword: parsePasswordString(record.newPassword, `${path}.newPassword`),
    };
};
exports.parseChangePasswordPayload = parseChangePasswordPayload;
const parseUserListQuery = (value, path = 'userListQuery') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    const keyword = (0, runtime_ts_1.parseOptionalText)(record.keyword, `${path}.keyword`);
    const role = (0, runtime_ts_1.parseOptionalValue)(record.role, parseUserRole, `${path}.role`);
    const rawStatus = record.status;
    return {
        page: record.page === undefined || record.page === null || record.page === ''
            ? 1
            : (0, runtime_ts_1.parsePositiveInteger)(record.page, `${path}.page`),
        pageSize: record.pageSize === undefined || record.pageSize === null || record.pageSize === ''
            ? 10
            : (0, runtime_ts_1.parsePositiveInteger)(record.pageSize, `${path}.pageSize`),
        ...(keyword !== undefined ? { keyword } : {}),
        ...(role !== undefined ? { role } : {}),
        ...(rawStatus === undefined || rawStatus === null || rawStatus === ''
            ? {}
            : { status: parseUserStatus(rawStatus, `${path}.status`) }),
    };
};
exports.parseUserListQuery = parseUserListQuery;
const parseCreateUserPayload = (value, path = 'createUserPayload') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    const realName = (0, runtime_ts_1.parseOptionalText)(record.realName, `${path}.realName`);
    const permissions = (0, runtime_ts_1.parseOptionalValue)(record.permissions, parsePermissions, `${path}.permissions`);
    return {
        username: (0, runtime_ts_1.parseNonEmptyString)(record.username, `${path}.username`),
        password: (0, runtime_ts_1.parseNonEmptyString)(record.password, `${path}.password`),
        role: record.role === undefined ? 'staff' : parseUserRole(record.role, `${path}.role`),
        ...(realName !== undefined ? { realName } : {}),
        ...(permissions !== undefined ? { permissions } : {}),
    };
};
exports.parseCreateUserPayload = parseCreateUserPayload;
const parseUpdateUserPayload = (value, path = 'updateUserPayload') => {
    const record = (0, runtime_ts_1.parseObject)(value, path);
    const realName = (0, runtime_ts_1.parseOptionalValue)(record.realName, runtime_ts_1.parseNonEmptyString, `${path}.realName`);
    const role = (0, runtime_ts_1.parseOptionalValue)(record.role, parseUserRole, `${path}.role`);
    const status = (0, runtime_ts_1.parseOptionalValue)(record.status, parseUserStatus, `${path}.status`);
    const password = (0, runtime_ts_1.parseOptionalValue)(record.password, runtime_ts_1.parseNonEmptyString, `${path}.password`);
    const permissions = record.permissions === null
        ? null
        : (0, runtime_ts_1.parseOptionalValue)(record.permissions, parsePermissions, `${path}.permissions`);
    return {
        ...(realName !== undefined ? { realName } : {}),
        ...(role !== undefined ? { role } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(password !== undefined ? { password } : {}),
        ...(record.permissions !== undefined ? { permissions } : {}),
    };
};
exports.parseUpdateUserPayload = parseUpdateUserPayload;
const parseLoginSuccessResponse = (value, path = 'loginResponse') => (0, runtime_ts_1.parseSuccessResponse)(value, (data, dataPath) => {
    const record = (0, runtime_ts_1.parseObject)(data, dataPath);
    return {
        token: (0, runtime_ts_1.parseNonEmptyString)(record.token, `${dataPath}.token`),
        user: (0, exports.parseAuthenticatedUser)(record.user, `${dataPath}.user`),
    };
}, path);
exports.parseLoginSuccessResponse = parseLoginSuccessResponse;
const parseCurrentUserSuccessResponse = (value, path = 'currentUserResponse') => (0, runtime_ts_1.parseSuccessResponse)(value, exports.parseManagedUserRecord, path);
exports.parseCurrentUserSuccessResponse = parseCurrentUserSuccessResponse;
const parseRefreshTokenSuccessResponse = (value, path = 'refreshTokenResponse') => (0, runtime_ts_1.parseSuccessResponse)(value, (data, dataPath) => {
    const record = (0, runtime_ts_1.parseObject)(data, dataPath);
    return {
        token: (0, runtime_ts_1.parseNonEmptyString)(record.token, `${dataPath}.token`),
    };
}, path);
exports.parseRefreshTokenSuccessResponse = parseRefreshTokenSuccessResponse;
const parseUserListSuccessResponse = (value, path = 'userListResponse') => (0, runtime_ts_1.parseSuccessResponse)(value, (data, dataPath) => {
    const record = (0, runtime_ts_1.parseObject)(data, dataPath);
    return {
        list: (0, runtime_ts_1.parseArray)(record.list, exports.parseManagedUserRecord, `${dataPath}.list`),
        total: (0, runtime_ts_1.parseIntegerInRange)(record.total, 0, Infinity, `${dataPath}.total`),
        page: (0, runtime_ts_1.parsePositiveInteger)(record.page, `${dataPath}.page`),
        pageSize: (0, runtime_ts_1.parsePositiveInteger)(record.pageSize, `${dataPath}.pageSize`),
    };
}, path);
exports.parseUserListSuccessResponse = parseUserListSuccessResponse;
const parseUserMutationSuccessResponse = (value, path = 'userMutationResponse') => (0, runtime_ts_1.parseSuccessResponse)(value, exports.parseManagedUserRecord, path);
exports.parseUserMutationSuccessResponse = parseUserMutationSuccessResponse;
const parseChangePasswordSuccessResponse = (value, path = 'changePasswordResponse') => (0, runtime_ts_1.parseMessageSuccessResponse)(value, path);
exports.parseChangePasswordSuccessResponse = parseChangePasswordSuccessResponse;
const parseLogoutSuccessResponse = (value, path = 'logoutResponse') => (0, runtime_ts_1.parseMessageSuccessResponse)(value, path);
exports.parseLogoutSuccessResponse = parseLogoutSuccessResponse;
const parseDeleteUserSuccessResponse = (value, path = 'deleteUserResponse') => (0, runtime_ts_1.parseMessageSuccessResponse)(value, path);
exports.parseDeleteUserSuccessResponse = parseDeleteUserSuccessResponse;
