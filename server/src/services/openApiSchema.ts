// 字段白名单同时用于数据库投影、响应序列化与 OpenAPI，避免文档与实际返回漂移。
const { SalesOrderStatus, PurchaseOrderStatus } =
  require('../../../shared/types/order-status.js') as {
    SalesOrderStatus: Record<string, string>;
    PurchaseOrderStatus: Record<string, string>;
  };

export interface OpenApiField {
  type: 'string' | 'integer' | 'boolean';
  nullable?: boolean;
  format?: string;
  description?: string;
  enum?: Array<string | number>;
}

export interface OpenApiResource {
  name: string;
  label: string;
  scope: string;
  fields: Record<string, OpenApiField>;
  keywordFields: string[];
  filters: string[];
  statuses: string[];
  itemFields?: Record<string, OpenApiField>;
}

const id: OpenApiField = { type: 'integer', description: '记录 ID' };
const integer: OpenApiField = { type: 'integer', nullable: true };
const text: OpenApiField = { type: 'string', nullable: true };
const dateTime: OpenApiField = { type: 'string', format: 'date-time', nullable: true };
const money: OpenApiField = {
  type: 'string',
  format: 'decimal',
  nullable: true,
  description: '十进制金额字符串，保留两位小数',
};
const base = { id, createdAt: dateTime, updatedAt: dateTime };
const productIdentity = { id, code: text, name: text, spec: text, unit: text, categoryId: integer };
const status: OpenApiField = { type: 'integer', nullable: true, enum: [0, 1] };
const contact = {
  ...base,
  code: text,
  name: text,
  contact: text,
  phone: text,
  address: text,
  status,
};
const order = {
  ...base,
  orderNo: text,
  totalAmount: { ...money, description: '原单商品总额；未扣退货，不代表当前应收或应付' },
  returnedAmount: { ...money, description: '累计退货金额，与原单总额分别返回' },
  dueDate: { ...text, format: 'date' },
  remark: text,
};
const items = {
  id,
  productId: integer,
  quantity: { ...integer, description: '原单数量，未扣退货' },
  returnedQty: { ...integer, description: '累计退货数量' },
  price: money,
  amount: { ...money, description: '原成交行金额，未扣退货' },
  snapshot_product_name: text,
  snapshot_product_code: text,
  snapshot_product_spec: text,
  snapshot_product_unit: text,
};

export const OPEN_API_RESOURCES: OpenApiResource[] = [
  {
    name: 'products',
    label: '商品',
    scope: 'products:view',
    fields: { ...base, ...productIdentity, salePrice: money, supplierId: integer, status },
    keywordFields: ['code', 'name'],
    filters: ['categoryId'],
    statuses: ['0', '1'],
  },
  {
    name: 'stocks',
    label: '库存',
    scope: 'stock:view',
    fields: {
      ...productIdentity,
      stockQty: { ...integer, description: '当前账面库存数量，不是可承诺库存；id 为商品 ID' },
      minStock: integer,
      maxStock: integer,
      status,
      updatedAt: dateTime,
    },
    keywordFields: ['code', 'name'],
    filters: ['categoryId'],
    statuses: ['0', '1'],
  },
  {
    name: 'customers',
    label: '客户',
    scope: 'customers:view',
    fields: { ...contact, shortName: text, creditPeriod: integer },
    keywordFields: ['code', 'name', 'shortName'],
    filters: [],
    statuses: ['0', '1'],
  },
  {
    name: 'suppliers',
    label: '供应商',
    scope: 'suppliers:view',
    fields: contact,
    keywordFields: ['code', 'name'],
    filters: [],
    statuses: ['0', '1'],
  },
  {
    name: 'sales',
    label: '销售单',
    scope: 'sales:view',
    fields: {
      ...order,
      customerId: integer,
      snapshot_customer_name: text,
      status: { ...text, enum: Object.values(SalesOrderStatus) },
      orderType: {
        ...text,
        enum: ['standard'],
      },
      orderDate: { ...text, format: 'date' },
      receivedAmount: money,
      businessFee: money,
      taxCost: money,
      transportationCost: money,
      needSplitDelivery: { type: 'boolean', nullable: true },
      deliveryStatus: { ...text, enum: ['pending', 'partial', 'completed'] },
    },
    keywordFields: ['orderNo', 'snapshot_customer_name'],
    filters: ['customerId'],
    statuses: Object.values(SalesOrderStatus),
    itemFields: { ...items, receivedQty: integer, deliveredQty: integer },
  },
  {
    name: 'purchases',
    label: '采购单',
    scope: 'purchases:view',
    fields: {
      ...order,
      supplierId: { ...integer, description: '单头供应商；明细可能属于其他供应商' },
      snapshot_supplier_name: text,
      status: { ...text, enum: Object.values(PurchaseOrderStatus) },
      paidAmount: { ...money, description: '单头已付款字段，不代表各明细供应商的付款分摊' },
      totalTaxAmount: money,
      otherFees: money,
    },
    keywordFields: ['orderNo', 'snapshot_supplier_name'],
    filters: ['supplierId'],
    statuses: Object.values(PurchaseOrderStatus),
    itemFields: { ...items, supplierId: integer, taxRate: money, taxAmount: money },
  },
];

export const buildOpenApiDocument = () => {
  const errorSchema = {
    type: 'object',
    required: ['success', 'code', 'message', 'requestId'],
    properties: {
      success: { type: 'boolean', enum: [false] },
      code: { type: 'string' },
      message: { type: 'string' },
      requestId: { type: 'string' },
    },
  };
  const response = (description: string, schema: object) => ({
    description,
    content: { 'application/json': { schema } },
  });
  const errors = {
    '400': response('参数无效（VALIDATION_ERROR）', errorSchema),
    '401': response('凭证缺失、失效或已撤销（UNAUTHORIZED）', errorSchema),
    '403': response('缺少凭证范围或账号当前权限（FORBIDDEN）', errorSchema),
    '404': response('记录或接口不存在（NOT_FOUND）', errorSchema),
    '429': {
      ...response('每凭证每分钟最多 60 次（RATE_LIMITED）', errorSchema),
      headers: {
        'Retry-After': { description: '可重试前等待的秒数', schema: { type: 'integer' } },
      },
    },
    '500': response('服务器错误（INTERNAL_SERVER_ERROR）', errorSchema),
    '503': response('认证服务暂不可用（SERVICE_UNAVAILABLE）', errorSchema),
  };
  const objectSchema = (fields: Record<string, OpenApiField>) => ({
    type: 'object',
    additionalProperties: false,
    required: Object.keys(fields),
    properties: fields,
  });
  const paths: Record<string, object> = {};
  for (const resource of OPEN_API_RESOURCES) {
    const recordSchema = objectSchema(resource.fields);
    const parameters = [
      {
        name: 'page',
        in: 'query',
        schema: { type: 'integer', minimum: 1, maximum: 1000000, default: 1 },
      },
      {
        name: 'pageSize',
        in: 'query',
        schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
      {
        name: 'keyword',
        in: 'query',
        description: `模糊查询 ${resource.keywordFields.join('、')}`,
        schema: { type: 'string', maxLength: 100 },
      },
      {
        name: 'status',
        in: 'query',
        description: '不传时包含全部状态，包括停用资料和已取消订单',
        schema: { type: 'string', enum: resource.statuses },
      },
      ...resource.filters.map((name) => ({
        name,
        in: 'query',
        schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
      })),
    ];
    const envelope = (data: object) => ({
      type: 'object',
      required: ['success', 'data'],
      properties: { success: { type: 'boolean', enum: [true] }, data },
    });
    const common = {
      tags: [resource.label],
      'x-required-permission': resource.scope,
      description: `需要凭证包含 ${resource.scope}，且签发账号当前仍有该权限。仅提供只读字段。`,
    };
    paths[`/${resource.name}`] = {
      get: {
        ...common,
        operationId: `list_${resource.name}`,
        summary: `查询${resource.label}列表`,
        parameters,
        responses: {
          ...errors,
          '200': response(
            '按 ID 降序排列的分页结果',
            envelope({
              type: 'object',
              required: ['list', 'total', 'page', 'pageSize'],
              properties: {
                list: { type: 'array', items: recordSchema },
                total: { type: 'integer' },
                page: { type: 'integer' },
                pageSize: { type: 'integer' },
              },
            }),
          ),
        },
      },
    };
    const detailSchema = resource.itemFields
      ? {
          ...recordSchema,
          required: [...recordSchema.required, 'items'],
          properties: {
            ...recordSchema.properties,
            items: { type: 'array', items: objectSchema(resource.itemFields) },
          },
        }
      : recordSchema;
    paths[`/${resource.name}/{id}`] = {
      get: {
        ...common,
        operationId: `get_${resource.name}`,
        summary: `查询${resource.label}详情`,
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
          },
        ],
        responses: {
          ...errors,
          '200': response('详情；订单包含按明细 ID 排序的商品行', envelope(detailSchema)),
        },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'SmartJXC 智能体只读 API',
      version: '1.0.0',
      description:
        '在系统设置的 API 接入中创建专用凭证。金额为十进制字符串，原单金额与退货金额分别返回，不推导财务净额。列表默认包含全部状态。每凭证每分钟最多 60 次；同时受站点 IP 限流限制。',
    },
    servers: [{ url: '/api/open/v1' }],
    security: [{ AgentBearer: [] }],
    components: {
      securitySchemes: {
        AgentBearer: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: '专用 API 凭证，不能使用网页登录 JWT',
        },
      },
    },
    paths,
  };
};
