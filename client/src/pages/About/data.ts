export const systemInfo = {
  name: 'SmartJXC 智能进销存系统',
  englishName: 'SmartJXC ERP',
  description: '覆盖采购、销售、送货、库存与财务的业务管理工具',
  summary:
    '围绕采购、销售、库存、财务、报价、送货等关键环节，统一处理日常业务、查询报表并维护系统记录。',
  valueTags: [
    '采购销售库存财务一体化',
    '报表对账与库存预警',
    '普通报价与销售送货',
    '数据安全与系统保障',
  ],
};

export const applicableScenarios = [
  {
    title: '统一经营流程',
    description: '适合需要集中管理采购、销售、库存与财务流程的企业经营场景。',
  },
  {
    title: '衔接日常业务',
    description: '衔接普通报价、开单、送货与客户和供应商往来记录。',
  },
  {
    title: '重视分析复盘',
    description: '支持往来对账、库存预警与销售采购统计。',
  },
  {
    title: '本地维护',
    description: '通过密码、审计日志和数据备份恢复维护系统记录。',
  },
];

export const businessFlowGroups = [
  {
    title: '销售履约链路',
    flow: '报价 → 销售 → 送货 → 收款',
    description: '从客户报价到成交、送货与收款，全流程可跟踪，减少重复录入和协同断点。',
  },
  {
    title: '采购库存链路',
    flow: '采购 → 入库 → 库存 → 付款',
    description: '围绕进货、入库、库存变化和付款过程进行统一管理，帮助企业掌握供货与库存节奏。',
  },
  {
    title: '主数据贯穿业务',
    flow: '客户 / 供应商 / 商品 / 分类',
    description: '客户、供应商、商品和分类信息贯穿采购与销售全流程，支撑日常业务录入与查询。',
  },
  {
    title: '经营分析支撑决策',
    flow: '报表 / 对账 / 预警',
    description: '通过普通报表、往来对账和库存预警，核对日常业务记录。',
  },
];

export const moduleGroups = [
  {
    title: '经营核心',
    description: '覆盖企业经营中最核心的进销存财业务环节。',
    modules: [
      {
        key: 'purchase',
        name: '采购管理',
        description: '管理采购订单、入库流程与供应协同。',
        icon: 'ShoppingCartOutlined',
        color: '#1890ff',
      },
      {
        key: 'sales',
        name: '销售管理',
        description: '支持销售开单、订单跟踪与客户业务处理。',
        icon: 'ShopOutlined',
        color: '#52c41a',
      },
      {
        key: 'stock',
        name: '库存管理',
        description: '掌握库存变化、库存流水与预警情况。',
        icon: 'InboxOutlined',
        color: '#faad14',
      },
      {
        key: 'finance',
        name: '财务管理',
        description: '处理收付款、财务报表与经营资金情况。',
        icon: 'AccountBookOutlined',
        color: '#722ed1',
      },
    ],
  },
  {
    title: '业务协同',
    description: '让业务前端环节衔接更顺畅。',
    modules: [
      {
        key: 'quote',
        name: '报价管理',
        description: '支持报价记录、价格跟踪与报价转销售。',
        icon: 'FileTextOutlined',
        color: '#13c2c2',
      },
      {
        key: 'delivery',
        name: '送货管理',
        description: '支持销售送货履约过程管理，贴近实际交付场景。',
        icon: 'CarOutlined',
        color: '#1677ff',
      },
      {
        key: 'todo',
        name: '待办事项',
        description: '集中呈现待处理业务与处理入口，提升日常协同效率。',
        icon: 'ClockCircleOutlined',
        color: '#fa8c16',
      },
    ],
  },
  {
    title: '主数据管理',
    description: '统一维护经营过程中的基础资料。',
    modules: [
      {
        key: 'customers',
        name: '客户管理',
        description: '管理客户资料与客户交易信息。',
        icon: 'TeamOutlined',
        color: '#eb2f96',
      },
      {
        key: 'suppliers',
        name: '供应商管理',
        description: '维护供应商信息与供货关系。',
        icon: 'SolutionOutlined',
        color: '#2f54eb',
      },
      {
        key: 'products',
        name: '商品管理',
        description: '统一维护商品资料，支撑采购、销售和库存业务。',
        icon: 'AppstoreOutlined',
        color: '#52c41a',
      },
      {
        key: 'categories',
        name: '分类管理',
        description: '规范商品分类，便于统计分析与日常检索。',
        icon: 'TagsOutlined',
        color: '#9254de',
      },
      {
        key: 'customer-prices',
        name: '客户专属价格',
        description: '支持按客户维护专属价格，适合差异化报价与长期合作场景。',
        icon: 'DollarOutlined',
        color: '#f5222d',
      },
    ],
  },
  {
    title: '经营分析',
    description: '帮助企业更清楚地看见业务数据与经营结果。',
    modules: [
      {
        key: 'sales-report',
        name: '销售报表',
        description: '查看销售统计、趋势变化与业务结果。',
        icon: 'BarChartOutlined',
        color: '#1677ff',
      },
      {
        key: 'purchase-report',
        name: '采购报表',
        description: '跟踪采购情况与供货数据。',
        icon: 'PieChartOutlined',
        color: '#13c2c2',
      },
      {
        key: 'finance-report',
        name: '财务报表',
        description: '掌握资金流向、收付款和财务情况。',
        icon: 'LineChartOutlined',
        color: '#722ed1',
      },
      {
        key: 'reconciliation',
        name: '销售对账',
        description: '支持对账核对，减少应收数据偏差。',
        icon: 'AuditOutlined',
        color: '#faad14',
      },
      {
        key: 'business-statistics',
        name: '经营统计',
        description: '查看销售、采购与收付款统计，核对日常经营记录。',
        icon: 'RiseOutlined',
        color: '#52c41a',
      },
      {
        key: 'warning',
        name: '库存预警与流水',
        description: '及时发现缺货风险并查看库存变化记录。',
        icon: 'AlertOutlined',
        color: '#fa541c',
      },
      {
        key: 'dashboard',
        name: '仪表盘趋势',
        description: '集中查看关键指标和经营趋势。',
        icon: 'DashboardOutlined',
        color: '#003a8c',
      },
    ],
  },
  {
    title: '系统维护',
    description: '保留身份验证、日志与数据维护能力。',
    modules: [
      {
        key: 'backup',
        name: '备份与恢复',
        description: '支持数据库备份恢复，保障数据安全。',
        icon: 'DatabaseOutlined',
        color: '#2f54eb',
      },
      {
        key: 'logs',
        name: '日志审计',
        description: '支持操作记录查看与问题追踪。',
        icon: 'FileSearchOutlined',
        color: '#fa8c16',
      },
      {
        key: 'security',
        name: '账号与维护',
        description: '支持密码验证和本地维护，保护业务操作入口。',
        icon: 'SafetyCertificateOutlined',
        color: '#52c41a',
      },
    ],
  },
];

export const valueHighlights = [
  {
    title: '业务更顺',
    description: '把采购、销售、库存、财务等关键流程放到一个系统内统一处理。',
  },
  {
    title: '管理更清',
    description: '通过报表、往来对账和库存预警，核对业务与资金记录。',
  },
  {
    title: '记录可查',
    description: '沿采购、销售与送货单据查看商品数量和往来记录。',
  },
  {
    title: '运行更稳',
    description: '结合密码验证、日志审计和备份恢复能力，维护日常业务记录。',
  },
];
