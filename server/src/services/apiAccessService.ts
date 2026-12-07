import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Op, Transaction } from 'sequelize';
import sequelize from '../config/database';
import type { JwtPayload, UserRole } from '../middleware/auth';
import ApiAccessKey from '../models/ApiAccessKey';
import User from '../models/User';
import { parseStoredPermissions } from './storedPermissions';
import { logActionStrict, logger } from '../utils/logger';

type PermissionRuntime = typeof import('../../../shared/constants/permissions.types');
const { resolvePermissionSet } =
  require('../../../shared/constants/permissions.js') as PermissionRuntime;

export const API_ACCESS_SCOPES = [
  { key: 'products:view', label: '商品查询' },
  { key: 'stock:view', label: '库存查询' },
  { key: 'customers:view', label: '客户查询' },
  { key: 'suppliers:view', label: '供应商查询' },
  { key: 'sales:view', label: '销售订单查询' },
  { key: 'purchases:view', label: '采购订单查询' },
] as const;

const scopeKeys: ReadonlySet<string> = new Set(API_ACCESS_SCOPES.map(({ key }) => key));
const audience = 'smartjxc-open-api';
const issuer = 'smartjxc';
const invalidCredentialMessage = 'API 凭证无效或已失效';

export class ApiAccessError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiAccessError';
  }
}

const invalidCredential = () => new ApiAccessError(401, invalidCredentialMessage);
const serviceUnavailable = () => new ApiAccessError(503, 'API 接入服务暂不可用，请稍后重试');
const secret = (): string => {
  if (!process.env.JWT_SECRET) throw serviceUnavailable();
  return process.env.JWT_SECRET;
};
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

const currentPermissions = (user: User): string[] => {
  return resolvePermissionSet(
    user.role as UserRole,
    parseStoredPermissions(user.permissions, user.id),
  );
};

const metadata = (key: ApiAccessKey, currentAuthEpoch: string) => ({
  id: key.id,
  name: key.name,
  userId: key.userId,
  scopes: key.scopes,
  expiresAt: key.expiresAt,
  revokedAt: key.revokedAt,
  lastUsedAt: key.lastUsedAt,
  createdAt: key.createdAt,
  invalidated: key.authEpoch !== currentAuthEpoch,
});

export interface CreateApiAccessKeyInput {
  name: string;
  scopes: string[];
  expiresInDays?: number;
}

export const createApiAccessKey = async (
  actor: JwtPayload,
  input: CreateApiAccessKeyInput,
  ip?: string,
) => {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const days = input.expiresInDays === undefined ? 90 : input.expiresInDays;
  if (
    name.length < 1 ||
    name.length > 80 ||
    !Array.isArray(input.scopes) ||
    input.scopes.length < 1 ||
    input.scopes.some((scope) => !scopeKeys.has(scope)) ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 365
  )
    throw new ApiAccessError(400, '凭证名称、查询范围或有效期不合法');

  const scopes = [...new Set(input.scopes)];
  try {
    return await sequelize.transaction({ logging: false }, async (transaction) => {
      const user = await User.findByPk(actor.userId, {
        attributes: ['id', 'username', 'role', 'status', 'permissions', 'authEpoch'],
        transaction,
        lock: transaction.LOCK.UPDATE,
        logging: false,
      });
      if (!user || user.status !== 1 || user.authEpoch !== actor.authEpoch)
        throw invalidCredential();
      if (user.role !== 'admin') throw new ApiAccessError(403, '仅管理员可以管理 API 凭证');
      if (scopes.some((scope) => !currentPermissions(user).includes(scope))) {
        throw new ApiAccessError(403, '不能授予超出当前账号权限的查询范围');
      }
      const jti = randomUUID();
      const expiresAt = new Date((Math.floor(Date.now() / 1000) + days * 86400) * 1000);
      const token = jwt.sign(
        {
          actorType: 'external_api',
          userId: user.id,
          exp: expiresAt.getTime() / 1000,
        },
        secret(),
        { algorithm: 'HS256', audience, issuer, jwtid: jti },
      );
      const key = await ApiAccessKey.create(
        {
          name,
          userId: user.id,
          jti,
          tokenHash: hashToken(token),
          authEpoch: user.authEpoch,
          scopes,
          expiresAt,
          revokedAt: null,
          lastUsedAt: null,
        },
        { transaction, logging: false },
      );
      await logActionStrict(
        transaction,
        user.id,
        user.username,
        'API 接入',
        '创建凭证',
        JSON.stringify({ keyId: key.id, scopes, expiresAt }),
        ip,
        String(key.id),
      );
      return { key: metadata(key, user.authEpoch), token };
    });
  } catch (error) {
    // ORM 异常可能含 SQL 参数，禁止向日志或外部响应转发原始异常。
    if (error instanceof ApiAccessError) throw error;
    throw serviceUnavailable();
  }
};

export const listApiAccessKeys = async (userId: number) => {
  try {
    const user = await User.findByPk(userId, {
      attributes: ['id', 'authEpoch'],
      logging: false,
    });
    if (!user) throw invalidCredential();
    const keys = await ApiAccessKey.findAll({
      where: { userId },
      attributes: [
        'id',
        'name',
        'userId',
        'scopes',
        'expiresAt',
        'revokedAt',
        'lastUsedAt',
        'createdAt',
        'authEpoch',
      ],
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
      logging: false,
    });
    return keys.map((key) => metadata(key, user.authEpoch));
  } catch (error) {
    if (error instanceof ApiAccessError) throw error;
    throw serviceUnavailable();
  }
};

export const revokeApiAccessKey = async (
  actor: JwtPayload,
  keyId: number,
  ip?: string,
): Promise<void> => {
  try {
    await sequelize.transaction({ logging: false }, async (transaction) => {
      const key = await ApiAccessKey.findOne({
        where: { id: keyId, userId: actor.userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
        logging: false,
      });
      if (!key) throw new ApiAccessError(404, 'API 凭证不存在');
      if (key.revokedAt) return;
      await key.update({ revokedAt: new Date() }, { transaction, logging: false });
      await logActionStrict(
        transaction,
        actor.userId,
        actor.username,
        'API 接入',
        '撤销凭证',
        JSON.stringify({ keyId }),
        ip,
        String(keyId),
      );
    });
  } catch (error) {
    if (error instanceof ApiAccessError) throw error;
    throw serviceUnavailable();
  }
};

export const deleteApiAccessKey = async (
  actor: JwtPayload,
  keyId: number,
  ip?: string,
): Promise<void> => {
  try {
    await sequelize.transaction({ logging: false }, async (transaction) => {
      const key = await ApiAccessKey.findOne({
        where: { id: keyId, userId: actor.userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
        logging: false,
      });
      if (!key) throw new ApiAccessError(404, 'API 凭证不存在');
      if (!key.revokedAt) throw new ApiAccessError(409, '请先撤销凭证，再删除记录');
      await key.destroy({ transaction, logging: false });
      // 仅删除凭证元数据，创建、撤销与删除的审计记录继续保留。
      await logActionStrict(
        transaction,
        actor.userId,
        actor.username,
        'API 接入',
        '删除凭证记录',
        JSON.stringify({ keyId }),
        ip,
        String(keyId),
      );
    });
  } catch (error) {
    if (error instanceof ApiAccessError) throw error;
    throw serviceUnavailable();
  }
};

export const authenticateApiAccessToken = async (
  token: string,
): Promise<{ keyId: number; user: JwtPayload; scopes: string[] }> => {
  const signingSecret = secret();
  let decoded: jwt.JwtPayload;
  try {
    if (typeof token !== 'string' || token.length > 4096) throw invalidCredential();
    const payload = jwt.verify(token, signingSecret, { algorithms: ['HS256'], audience, issuer });
    if (
      typeof payload === 'string' ||
      payload.actorType !== 'external_api' ||
      !Number.isSafeInteger(payload.userId) ||
      payload.userId <= 0 ||
      typeof payload.jti !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.jti) ||
      !Number.isSafeInteger(payload.exp)
    )
      throw invalidCredential();
    decoded = payload;
  } catch {
    throw invalidCredential();
  }

  try {
    // 两次读取必须来自同一快照，避免普通登出迁移代次时误判有效凭证失效。
    const { key, user, scopes } = await sequelize.transaction(
      {
        isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
        readOnly: true,
        logging: false,
      },
      async (transaction) => {
        const key = await ApiAccessKey.findOne({
          where: { jti: decoded.jti, tokenHash: hashToken(token) },
          transaction,
          logging: false,
        });
        if (
          !key ||
          key.revokedAt ||
          !Number.isFinite(new Date(key.expiresAt).getTime()) ||
          new Date(key.expiresAt).getTime() <= Date.now() ||
          key.userId !== decoded.userId ||
          !Array.isArray(key.scopes)
        )
          throw invalidCredential();
        const user = await User.findByPk(key.userId, {
          attributes: ['id', 'username', 'role', 'status', 'permissions', 'authEpoch'],
          transaction,
          logging: false,
        });
        if (!user || user.status !== 1 || user.authEpoch !== key.authEpoch)
          throw invalidCredential();
        const permissions = currentPermissions(user);
        const scopes = [...new Set(key.scopes)].filter(
          (scope) => scopeKeys.has(scope) && permissions.includes(scope),
        );
        return { key, user, scopes };
      },
    );

    // 只读事务结束后，每分钟至多更新一次最近调用时间，不记录凭证内容。
    const now = new Date();
    if (!key.lastUsedAt || new Date(key.lastUsedAt).getTime() <= now.getTime() - 60000) {
      await ApiAccessKey.update(
        { lastUsedAt: now },
        {
          where: {
            id: key.id,
            revokedAt: null,
            [Op.or]: [
              { lastUsedAt: null },
              { lastUsedAt: { [Op.lte]: new Date(now.getTime() - 60000) } },
            ],
          },
          logging: false,
        },
      ).catch(() => logger.warn('api_access_last_used_update_failed', { keyId: key.id }));
    }
    return {
      keyId: key.id,
      user: {
        userId: user.id,
        username: user.username,
        role: user.role,
        authEpoch: user.authEpoch,
        permissions: scopes,
      },
      scopes,
    };
  } catch (error) {
    if (error instanceof ApiAccessError) throw error;
    throw serviceUnavailable();
  }
};
