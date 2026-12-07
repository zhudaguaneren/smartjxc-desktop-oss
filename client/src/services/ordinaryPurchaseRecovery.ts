import {
  createOrdinaryOrderRecovery,
  type OrdinaryOrderIdentity,
  type OrdinaryOrderRecoveryLease,
  type OrdinaryOrderRecoveryOptions,
} from './ordinaryOrderRecovery';

export type OrdinaryPurchaseIdentity = OrdinaryOrderIdentity;
export type OrdinaryPurchaseRecoveryLease = OrdinaryOrderRecoveryLease;

export function createOrdinaryPurchaseRecovery(options: OrdinaryOrderRecoveryOptions = {}) {
  return createOrdinaryOrderRecovery(
    {
      storagePrefix: 'smartjxc.purchase-create.pending.v1:',
      keyPrefix: '',
      messages: {
        unavailable: '采购创建恢复记录无法访问，请核对原单后再操作',
        invalid: '采购创建恢复记录异常，请核对原单后再操作',
        accountRequired: '采购创建恢复需要当前账号',
        previousOrderPending: '上一张采购单创建结果待核对，请恢复原输入或到采购列表核对',
        invalidOrderIdentity: '采购创建返回的单据身份异常，请核对原单',
      },
    },
    options,
  );
}

export const ordinaryPurchaseRecovery = createOrdinaryPurchaseRecovery();
