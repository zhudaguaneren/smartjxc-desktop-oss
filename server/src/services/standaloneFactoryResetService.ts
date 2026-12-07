import { guardSalesPurchaseLinkResetModelNames } from './purchase/retiredPurchaseReferenceProbe';
import { guardOrderApprovalResetModelNames } from './retiredOrderApprovalProbe';
import { Transaction } from 'sequelize';
import { sequelize, User } from '../models';
import type { JwtPayload } from '../middleware/auth';
import { ApiError } from '../utils/errors';
import { logActionStrict } from '../utils/logger';
import { assertDataLifecycleCoverage, getResetModelNames } from './dataLifecycleRegistry';
import { sessionIsCurrent } from './restoreTargetIdentity';
import { guardComprehensiveOrderAndFundResetModelNames } from './retiredComprehensiveOrderAndFundTableProbe';
import { guardAdvanceDeliveryResetModelNames } from './retiredAdvanceDeliveryTableProbe';

export type FactoryResetActor = Pick<JwtPayload, 'userId' | 'username' | 'authEpoch'>;

type FactoryResetOutcome =
  | Readonly<{ kind: 'completed'; value: void }>
  | Readonly<{ kind: 'rejected'; error: unknown }>;

const factoryTransactionOptions = {
  isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE,
  logging: false,
} as const;

const invalidFactorySession = () =>
  new ApiError(401, '登录状态已失效，请重新登录', 'FACTORY_RESET_SESSION_INVALID');

function assertFactorySessionCurrent(verifiedExpiresAt: number | null | undefined): void {
  if (verifiedExpiresAt !== undefined && !sessionIsCurrent(verifiedExpiresAt))
    throw invalidFactorySession();
}

function checkFactoryResetInput(
  actor: FactoryResetActor,
  password: string,
  confirmText: string,
): ApiError | undefined {
  if (confirmText !== '确认恢复出厂设置')
    return new ApiError(400, '确认文本不正确', 'INVALID_FACTORY_RESET_CONFIRMATION');
  if (
    !actor ||
    !Number.isSafeInteger(actor.userId) ||
    actor.userId <= 0 ||
    typeof actor.username !== 'string' ||
    !actor.username ||
    typeof actor.authEpoch !== 'string' ||
    !actor.authEpoch
  )
    return invalidFactorySession();
  if (typeof password !== 'string' || !password)
    return new ApiError(403, '密码验证失败', 'FACTORY_RESET_PASSWORD_INVALID');
  return undefined;
}

async function clearFactoryData(
  transaction: Transaction,
  actor: FactoryResetActor,
  password: string,
  ip?: string,
  verifiedExpiresAt?: number | null,
): Promise<void> {
  assertFactorySessionCurrent(verifiedExpiresAt);
  // 锁全用户范围；零用户、第二用户或非固定管理员均拒绝，不能借清库默默修复。
  const users = await User.findAll({
    attributes: ['id', 'username', 'role', 'status', 'authEpoch', 'password'],
    order: [['id', 'ASC']],
    limit: 2,
    transaction,
    lock: transaction.LOCK.UPDATE,
    logging: false,
  });
  assertFactorySessionCurrent(verifiedExpiresAt);
  const user = users[0];
  if (
    users.length !== 1 ||
    user.id !== 1 ||
    user.username !== 'admin' ||
    user.role !== 'admin' ||
    user.status !== 1
  )
    throw new ApiError(409, '本机管理员状态异常，已拒绝出厂重置', 'LOCAL_ADMIN_STATE_INVALID');
  if (
    actor.userId !== user.id ||
    actor.username !== user.username ||
    actor.authEpoch !== user.authEpoch
  )
    throw invalidFactorySession();
  const passwordMatches = await user.validatePassword(password);
  assertFactorySessionCurrent(verifiedExpiresAt);
  if (!passwordMatches) throw new ApiError(403, '密码验证失败', 'FACTORY_RESET_PASSWORD_INVALID');

  const username = user.username;
  const targetId = String(user.id);
  const modelsAfterComprehensiveOrderAndFund = await guardComprehensiveOrderAndFundResetModelNames(getResetModelNames('factory'), transaction);
  const modelsAfterAdvanceDelivery = await guardAdvanceDeliveryResetModelNames(modelsAfterComprehensiveOrderAndFund, transaction);
  const modelsAfterApproval = await guardOrderApprovalResetModelNames(modelsAfterAdvanceDelivery, transaction);
  const resetModels = await guardSalesPurchaseLinkResetModelNames(modelsAfterApproval, transaction);
  // 首次破坏性写入前最后一次核验，写入开始后由原事务给出确定或未知终态。
  assertFactorySessionCurrent(verifiedExpiresAt);
  for (const name of resetModels)
    await sequelize.models[name].destroy({ where: {}, transaction, logging: false });
  // 依赖及凭证已按登记顺序清理，最后删除身份，不创建管理员或写默认口令。
  await User.destroy({ where: {}, transaction, logging: false });
  await logActionStrict(
    transaction,
    null,
    username,
    '系统设置',
    '恢复出厂设置',
    JSON.stringify({ resetScope: 'factory', authenticationState: 'setup-required' }),
    ip,
    targetId,
  );
}

/** 仅提供事务服务；HTTP调用方仍必须验证本轮实例及Host/Origin，不自动重试。 */
export async function resetStandaloneFactoryData(
  actor: FactoryResetActor,
  password: string,
  confirmText: string,
  ip?: string,
): Promise<void> {
  const inputError = checkFactoryResetInput(actor, password, confirmText);
  if (inputError) throw inputError;

  assertDataLifecycleCoverage(Object.keys(sequelize.models));
  await sequelize.transaction(factoryTransactionOptions, (transaction) =>
    clearFactoryData(transaction, actor, password, ip),
  );
}

/**
 * 仅在自有事务终态已确认时交付维护结果。可信HTTP调用须传同一会话核实的截止。
 * 保留原未带截止的内部调用；显式传入空截止不能退回旧入口。
 */
export async function resetStandaloneFactoryDataWithOutcome(
  actor: FactoryResetActor,
  password: string,
  confirmText: string,
  ip?: string,
  ...trustedDeadline: [] | [verifiedExpiresAt: number | null]
): Promise<FactoryResetOutcome> {
  const inputError = checkFactoryResetInput(actor, password, confirmText);
  if (inputError) return { kind: 'rejected', error: inputError };

  const verifiedExpiresAt = trustedDeadline.length === 0 ? undefined : (trustedDeadline[0] ?? null);
  assertDataLifecycleCoverage(Object.keys(sequelize.models));
  if (verifiedExpiresAt !== undefined && !sessionIsCurrent(verifiedExpiresAt)) {
    return { kind: 'rejected', error: invalidFactorySession() };
  }
  const transaction = await sequelize.transaction(factoryTransactionOptions);
  try {
    await clearFactoryData(transaction, actor, password, ip, verifiedExpiresAt);
  } catch (error) {
    // 方言可能先结束事务再抛错；finished 只防止重复回滚，不能证明回滚成功。
    if ((transaction as Transaction & { finished?: string }).finished) throw error;
    try {
      await transaction.rollback();
    } catch {
      throw error;
    }
    return { kind: 'rejected', error };
  }

  // 一旦开始提交，拒绝无法区分尚未提交与回执丢失，保留原错且不再回滚。
  await transaction.commit();
  return { kind: 'completed', value: undefined };
}
