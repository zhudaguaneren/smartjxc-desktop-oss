import {
  createOrdinaryOrderRecovery,
  type OrdinaryOrderRecoveryLease,
  type OrdinaryOrderRecoveryOptions,
} from './ordinaryOrderRecovery';

export type OrdinarySalesRecoveryLease = OrdinaryOrderRecoveryLease;

export function createOrdinarySalesRecovery(options: OrdinaryOrderRecoveryOptions = {}) {
  return createOrdinaryOrderRecovery(
    {
      storagePrefix: 'smartjxc.sales-create.pending.v1:',
      // 销售租约即使与采购命中相同 UUID，也不能操作采购记录。
      keyPrefix: 'sales-',
      messages: {
        unavailable: '销售创建恢复记录无法访问，请核对原单后再操作',
        invalid: '销售创建恢复记录异常，请核对原单后再操作',
        accountRequired: '销售创建恢复需要当前账号',
        previousOrderPending: '上一张销售单创建结果待核对，请恢复原输入或到销售列表核对',
        invalidOrderIdentity: '销售创建返回的单据身份异常，请核对原单',
      },
    },
    options,
  );
}

export const ordinarySalesRecovery = createOrdinarySalesRecovery();
