export type FlowSceneId = "normal" | "batch" | "overview";
export type FlowPoint = [number, number];
export interface FlowNode {
  id: string;
  x: number;
  y: number;
  title: string;
  subtitle: string;
  type: string;
  detail: string;
  width: number;
}
export interface FlowEdge {
  from: string;
  to: string;
  points: FlowPoint[];
  label: string;
  type: "" | "gold" | "green" | "relation";
  labelPosition?: FlowPoint;
}
export interface FlowScene {
  title: string;
  subtitle: string;
  width: number;
  height: number;
  caption: string;
  takeaway: string;
  note: string;
  lanes: {
    x: number;
    y: number;
    w: number;
    h: number;
    title: string;
    labelX?: number;
  }[];
  nodes: FlowNode[];
  edges: FlowEdge[];
}
const node = (
  id: string,
  x: number,
  y: number,
  title: string,
  subtitle: string,
  type = "",
  detail = "",
  width = 148,
): FlowNode => ({ id, x, y, title, subtitle, type, detail, width });
const edge = (
  from: string,
  to: string,
  points: FlowPoint[],
  label = "",
  type: FlowEdge["type"] = "",
  labelPosition?: FlowPoint,
): FlowEdge => ({ from, to, points, label, type, labelPosition });
export const flowTabs: {
  id: FlowSceneId;
  number: string;
  title: string;
  subtitle: string;
}[] = [
  {
    id: "normal",
    number: "01",
    title: "正常销售",
    subtitle: "按单销售 · 出库收款",
  },
  {
    id: "batch",
    number: "02",
    title: "分批送货",
    subtitle: "多次交付 · 完成订单",
  },
  {
    id: "overview",
    number: "⊞",
    title: "完整总览",
    subtitle: "普通销售与分批交付",
  },
];
export function isFlowSceneId(value: string): value is FlowSceneId {
  return flowTabs.some((tab) => tab.id === value);
}
export const MIN_FLOWCHART_SCALE = 0.65;
export const MAX_FLOWCHART_SCALE = 1.5;
export function clampFlowchartScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.max(
    MIN_FLOWCHART_SCALE,
    Math.min(MAX_FLOWCHART_SCALE, Math.round(scale * 1000) / 1000),
  );
}
export function calculateFlowchartScale({
  availableWidth,
  contentWidth,
}: {
  availableWidth: number;
  contentWidth: number;
}): number {
  if (availableWidth <= 0 || contentWidth <= 0) return 1;
  return clampFlowchartScale(Math.min(1, availableWidth / contentWidth));
}
export const flowScenes: Record<FlowSceneId, FlowScene> = {
  normal: {
    title: "正常销售",
    subtitle: "库存判断 → 确认 → 出库 → 收款",
    width: 1020,
    height: 480,
    caption: "一张销售单，两种库存路径，最终汇合到出库与收款。",
    takeaway: "库存充足具名确认销售单；缺货先独立补货，采购入库后重新核库。",
    note: "采购入库和销售确认分别执行；出库成功后查看客户应收并按实际到账登记收款。交付完成与收款完成分别确认。",
    lanes: [
      { x: 18, y: 55, w: 890, h: 103, title: "01  建单与库存判断" },
      {
        x: 362,
        y: 205,
        w: 546,
        h: 100,
        labelX: 555,
        title: "02  库存不足 · 采购补货",
      },
      { x: 187, y: 355, w: 721, h: 103, title: "03  出库与收款" },
    ],
    nodes: [
      node(
        "create",
        30,
        80,
        "新建普通销售草稿",
        "录入客户与明细",
        "",
        "保存销售草稿，核对客户、商品、地址快照和金额。",
      ),
      node(
        "stock",
        205,
        80,
        "核对实际库存",
        "按当前实存判断",
        "neutral",
        "根据当前实际库存核对能否一次出库，缺货时先独立补货。",
      ),
      node(
        "check",
        380,
        80,
        "库存充足？",
        "核对普通出库条件",
        "gold condition",
        "库存充足可具名确认销售单；缺货时独立采购补货，入库后重新核库。",
      ),
      node(
        "submit",
        555,
        80,
        "核对原销售单",
        "单号、商品与金额",
        "",
        "核对当前会话及原销售单号后，由有确认权限的人员确认销售单。",
      ),
      node(
        "approve",
        730,
        80,
        "确认销售单",
        "具名确认一次生效",
        "neutral",
        "确认普通销售单时在同一事务校验库存和金额并出库，响应未知先回查原单。",
      ),
      node(
        "purchase",
        380,
        230,
        "新建普通采购草稿",
        "独立补货",
        "gold",
        "缺货时独立创建普通采购草稿补充实际库存。",
      ),
      node(
        "p-submit",
        555,
        230,
        "核对采购草稿",
        "单号、供应商与金额",
        "gold",
        "核对原采购单号、供应商、商品数量和采购金额。",
      ),
      node(
        "p-approve",
        730,
        230,
        "确认普通采购入库",
        "增加实际库存",
        "gold",
        "具名确认普通采购单入库；入库不自动确认销售或推进销售到货数量，回到原销售单重新核库。",
      ),
      node(
        "out",
        730,
        380,
        "销售确认后出库",
        "库存与业务同事务",
        "",
        "普通销售确认成功才完成出库；采购补货后仍须独立确认原销售单。",
      ),
      node(
        "receivable",
        555,
        380,
        "查看客户应收",
        "财务 · 应收管理",
        "",
        "销售业务对应的客户应收在财务模块中查看和管理。",
      ),
      node(
        "pay",
        380,
        380,
        "登记收款",
        "按实际到账处理",
        "",
        "在财务模块依据实际到账情况登记收款；交付完成与收款完成应分别确认。",
      ),
      node(
        "done",
        205,
        380,
        "业务闭环",
        "交付与收款完成",
        "green end",
        "销售商品交付完成，且对应款项已收齐，完成交付与收款闭环。",
      ),
    ],
    edges: [
      edge("create", "stock", [
        [178, 112],
        [205, 112],
      ]),
      edge("stock", "check", [
        [353, 112],
        [380, 112],
      ]),
      edge(
        "check",
        "submit",
        [
          [528, 112],
          [555, 112],
        ],
        "是",
        "green",
        [541, 98],
      ),
      edge("submit", "approve", [
        [703, 112],
        [730, 112],
      ]),
      edge(
        "check",
        "purchase",
        [
          [454, 144],
          [454, 230],
        ],
        "否 · 补货",
        "gold",
        [493, 186],
      ),
      edge(
        "purchase",
        "p-submit",
        [
          [528, 262],
          [555, 262],
        ],
        "",
        "gold",
      ),
      edge(
        "p-submit",
        "p-approve",
        [
          [703, 262],
          [730, 262],
        ],
        "",
        "gold",
      ),
      edge(
        "p-approve",
        "stock",
        [[804, 294], [804, 330], [279, 330], [279, 144]],
        "入库后重新核库",
        "gold",
        [520, 330],
      ),
      edge(
        "approve",
        "out",
        [
          [878, 112],
          [951, 112],
          [951, 412],
          [878, 412],
        ],
        "确认成功",
        "",
        [950, 325],
      ),
      edge("out", "receivable", [
        [730, 412],
        [703, 412],
      ]),
      edge("receivable", "pay", [
        [555, 412],
        [528, 412],
      ]),
      edge(
        "pay",
        "done",
        [
          [380, 412],
          [353, 412],
        ],
        "",
        "green",
      ),
    ],
  },
  batch: {
    title: "分批送货",
    subtitle: "销售建单 → 按需补货 → 分批交付",
    width: 1020,
    height: 510,
    caption: "确认分批销售单时不扣库，补货与实际批次送达分别处理。",
    takeaway: "普通采购独立补货，创建待送保留占用，确认送达才按批次扣库存。",
    note: "全部批次确认送达后销售单自动完成；财务收款独立处理。可创建数量未知或为零时先回查和核对库存。",
    lanes: [
      { x: 18, y: 55, w: 890, h: 103, title: "01  选择分批模式并判断库存" },
      {
        x: 187,
        y: 205,
        w: 721,
        h: 100,
        labelX: 610,
        title: "02  缺货时补充采购",
      },
      { x: 187, y: 355, w: 721, h: 103, title: "03  按批次交付" },
    ],
    nodes: [
      node(
        "create",
        30,
        80,
        "新建分批销售草稿",
        "录入客户与明细",
        "",
        "选择分批送货，保存普通销售草稿并核对客户、明细、地址和金额。",
      ),
      node("stock", 555, 80, "回查送货进度", "核对可创建数量", "neutral", "读取同一销售明细的送货进度和可创建数量；失败时先重试并核对库存。"),
      node(
        "check",
        730,
        80,
        "本次可创建？",
        "按当前可用数量判断",
        "gold condition", "可创建数量大于零才安排本次待送单；缺货时独立补货后回查。",
      ),
      node("submit", 205, 80, "核对原销售单", "单号、商品与金额", "", "核对原销售单号、商品和金额，由有确认权限的人员具名确认。"),
      node("approve", 380, 80, "确认分批销售单", "确认时不扣库存", "neutral", "确认分批销售单后进入进行中；不在确认时出库，库存按实际送货批次扣减。"),
      node(
        "ongoing",
        205,
        230,
        "等待可用库存",
        "保留进行中销售单",
        "gold",
        "缺货时保留原销售单，独立补货后重新核对送货进度。",
      ),
      node(
        "purchase",
        380,
        230,
        "新建普通采购单",
        "独立采购补货",
        "gold",
        "普通采购单与销售单分别核对和确认，按各自原单办理。",
      ),
      node("p-approve", 555, 230, "确认普通采购入库", "补充实际库存", "gold", "采购入库增加实际库存；销售确认和实际送达分别办理。"),
      node("ready", 730, 230, "回查可创建数量", "重新核对送货进度", "gold", "补货后回查原销售明细的可创建数量，再安排待送单。"),
      node(
        "delivery",
        730,
        380,
        "创建待送并确认送达",
        "按实际批次扣库存",
        "",
        "创建待送单保留占用，确认送达时校验实际库存并按本批数量出库。",
      ),
      node(
        "check-done",
        555,
        380,
        "全部送达完成？",
        "核对剩余待履约量",
        "gold condition",
        "未全部完成时核对库存后继续补送；全部批次确认送达后销售单自动完成。",
      ),
      node(
        "done",
        380,
        380,
        "销售单自动完成",
        "全部商品交付完成",
        "green",
        "所有批次送货完成后，销售单自动完成。财务收款独立处理。",
      ),
      node("end", 205, 380, "履约结束", "收款在财务处理", "green end"),
    ],
    edges: [
      edge("create", "submit", [[178,112],[205,112]]),
      edge("stock", "check", [[703,112],[730,112]]),
      edge(
        "check",
        "delivery",
        [[878,112],[940,112],[940,412],[878,412]],
        "是",
        "green",
        [940,402],
      ),
      edge("submit", "approve", [[353,112],[380,112]]),
      edge(
        "check",
        "ongoing",
        [[804,144],[804,190],[279,190],[279,230]],
        "否",
        "gold",
        [279,180],
      ),
      edge(
        "ongoing",
        "purchase",
        [[353,262],[380,262]],
        "",
        "gold",
      ),
      edge(
        "purchase",
        "p-approve",
        [[528,262],[555,262]],
        "",
        "gold",
      ),
      edge(
        "p-approve",
        "ready",
        [[703,262],[730,262]],
        "",
        "gold",
      ),
      edge(
        "ready",
        "delivery",
        [[804,294],[804,380]],
        "",
        "gold",
      ),
      edge("approve", "stock", [[528,112],[555,112]]),
      edge("delivery", "check-done", [[730,412],[703,412]]),
      edge(
        "check-done",
        "delivery",
        [[629,444],[629,480],[804,480],[804,444]],
        "否 · 继续补送",
        "gold",
        [804,470],
      ),
      edge(
        "check-done",
        "done",
        [[555,412],[528,412]],
        "是",
        "green",
        [528,402],
      ),
      edge(
        "done",
        "end",
        [[380,412],[353,412]],
        "",
        "green",
      ),
    ],
  },
  overview: {
    title: "完整总览",
    subtitle: "业务模式 → 核心路径 → 对应终点",
    width: 1020,
    height: 350,
    caption: "先选业务模式，再看履约与结算如何完成。点击模式节点进入详细流程。",
    takeaway: "普通销售按单确认出库，分批销售按实际送达批次扣库。",
    note: "普通采购独立补货，不自动确认销售；交付和收款分别完成。点击普通销售或分批送货入口查看详细流程。",
    lanes: [],
    nodes: [
      node(
        "start",
        30,
        225,
        "选择业务模式",
        "根据实际业务场景",
        "gold condition",
      ),
      node(
        "normal",
        245,
        65,
        "正常销售",
        "按单履约与收款",
        "",
        "查看普通草稿、独立补货、具名确认出库和收款流程。",
        190,
      ),
      node(
        "batch",
        245,
        225,
        "分批送货",
        "按批次持续交付",
        "",
        "查看分批销售确认、独立采购补货、待送占用和实际送达扣库。",
        190,
      ),
      node(
        "n-process",
        490,
        65,
        "具名确认销售出库",
        "缺货时独立补货",
        "neutral",
        "采购入库后重新核库，销售仍须独立具名确认出库。",
        190,
      ),
      node(
        "b-process",
        490,
        225,
        "独立补货与分批交付",
        "按当前可创建数量",
        "neutral",
        "分批销售确认时不扣库，创建待送保留占用，确认送达时扣减本批库存。",
        190,
      ),
      node(
        "n-end",
        755,
        65,
        "销售交付与收款完成",
        "业务闭环",
        "green end",
        "销售交付与对应款项收款均已完成。",
        210,
      ),
      node(
        "b-end",
        755,
        225,
        "全部送货后订单完成",
        "财务收款独立处理",
        "green end",
        "全部批次完成后销售单自动完成。",
        210,
      ),
    ],
    edges: [
      edge("start", "normal", [
        [178, 257],
        [209, 257],
        [209, 97],
        [245, 97],
      ]),
      edge("start", "batch", [
        [178, 257],
        [245, 257],
      ]),
      edge("normal", "n-process", [
        [435, 97],
        [490, 97],
      ]),
      edge("batch", "b-process", [
        [435, 257],
        [490, 257],
      ]),
      edge(
        "n-process",
        "n-end",
        [
          [680, 97],
          [755, 97],
        ],
        "",
        "green",
      ),
      edge(
        "b-process",
        "b-end",
        [
          [680, 257],
          [755, 257],
        ],
        "",
        "green",
      ),
    ],
  },
};
