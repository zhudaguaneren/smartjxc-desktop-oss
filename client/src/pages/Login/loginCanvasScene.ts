import {
  BrainCircuit,
  ClipboardList,
  FileCheck2,
  LayoutDashboard,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface Point {
  x: number;
  y: number;
}

export interface WorkflowNode {
  id: string;
  label: string;
  signal: string;
  icon: LucideIcon;
  accent: string;
  desktop: Point;
  mobile: Point;
}

export interface IntelligenceCard {
  id: string;
  title: string;
  value: string;
  description: string;
  accent: string;
  desktop: Point;
}

export interface LoginCanvasScene {
  brandPill: string;
  hubEyebrow: string;
  hubTitle: string;
  workflowNodes: WorkflowNode[];
  intelligenceCards: IntelligenceCard[];
  networkHubPoint: {
    desktop: Point;
    mobile: Point;
  };
}

const colors = {
  cyan: {
    300: '#7dd3fc',
    400: '#38bdf8',
  },
  amber: {
    300: '#f7d48b',
    400: '#f1c15e',
  },
} as const;

export const LOGIN_CANVAS_SCENE: LoginCanvasScene = {
  brandPill: '协同效率 × 智能决策',
  hubEyebrow: 'Business Network',
  hubTitle: '经营协同中枢',
  workflowNodes: [
    {
      id: 'todo',
      label: '待办',
      signal: '关键事项统一收口',
      icon: ClipboardList,
      accent: colors.cyan[300],
      desktop: { x: 118, y: 328 },
      mobile: { x: 42, y: 216 },
    },
    {
      id: 'approval',
      label: '审批',
      signal: '流程状态实时回传',
      icon: ShieldCheck,
      accent: colors.amber[400],
      desktop: { x: 286, y: 230 },
      mobile: { x: 104, y: 124 },
    },
    {
      id: 'quote',
      label: '报价',
      signal: '前端协同即时推进',
      icon: FileCheck2,
      accent: colors.cyan[400],
      desktop: { x: 430, y: 364 },
      mobile: { x: 176, y: 214 },
    },
    {
      id: 'delivery',
      label: '送货',
      signal: '履约动作在线联动',
      icon: Truck,
      accent: colors.amber[300],
      desktop: { x: 646, y: 228 },
      mobile: { x: 246, y: 126 },
    },
    {
      id: 'dashboard',
      label: '仪表盘',
      signal: '经营态势一屏总览',
      icon: LayoutDashboard,
      accent: colors.cyan[300],
      desktop: { x: 748, y: 346 },
      mobile: { x: 304, y: 214 },
    },
    {
      id: 'ai',
      label: 'AI 分析',
      signal: '洞察建议快速回流',
      icon: BrainCircuit,
      accent: colors.amber[400],
      desktop: { x: 818, y: 470 },
      mobile: { x: 246, y: 318 },
    },
  ] satisfies WorkflowNode[],
  intelligenceCards: [
    {
      id: 'efficiency',
      title: '协同效率',
      value: '待办 / 审批 / 报价同链路收拢',
      description: '减少跨模块跳转，业务动作直接在一条流程线上持续推进。',
      accent: colors.cyan[400],
      desktop: { x: 748, y: 78 },
    },
    {
      id: 'insight',
      title: '智能决策',
      value: '仪表盘联动 AI 洞察',
      description: '趋势、预警与智能建议从数据层直达经营动作层。',
      accent: colors.amber[400],
      desktop: { x: 188, y: 424 },
    },
    {
      id: 'cadence',
      title: '执行态势',
      value: '经营链路持续在线',
      description: '送货履约、经营指标和关键提醒在同一视觉中保持同步。',
      accent: colors.cyan[300],
      desktop: { x: 596, y: 442 },
    },
  ] satisfies IntelligenceCard[],
  networkHubPoint: {
    desktop: { x: 438, y: 88 },
    mobile: { x: 170, y: 92 },
  },
};

export const CUSTOMER_PORTAL_LOGIN_CANVAS_SCENE: LoginCanvasScene = {
  brandPill: '订单交付 × 账务核对',
  hubEyebrow: 'Customer Portal',
  hubTitle: '贵司业务查询',
  workflowNodes: [
    {
      id: 'order-overview',
      label: '订单查询',
      signal: '订单明细与金额随时查看',
      icon: ClipboardList,
      accent: colors.cyan[300],
      desktop: { x: 118, y: 328 },
      mobile: { x: 42, y: 216 },
    },
    {
      id: 'payment-cadence',
      label: '交付进度',
      signal: '已送与待送数量清晰呈现',
      icon: ShieldCheck,
      accent: colors.amber[400],
      desktop: { x: 286, y: 230 },
      mobile: { x: 104, y: 124 },
    },
    {
      id: 'product-mix',
      label: '月度对账',
      signal: '采购与收款流水按月核对',
      icon: FileCheck2,
      accent: colors.cyan[400],
      desktop: { x: 430, y: 364 },
      mobile: { x: 176, y: 214 },
    },
    {
      id: 'unsettled',
      label: '待结算',
      signal: '先送货单据与结算状态查询',
      icon: Truck,
      accent: colors.amber[300],
      desktop: { x: 646, y: 228 },
      mobile: { x: 246, y: 126 },
    },
    {
      id: 'trend-review',
      label: '采购周期',
      signal: '本月、上月与本季度可切换',
      icon: LayoutDashboard,
      accent: colors.cyan[300],
      desktop: { x: 748, y: 346 },
      mobile: { x: 304, y: 214 },
    },
    {
      id: 'executive-dashboard',
      label: '只读查看',
      signal: '仅查看贵司专属业务记录',
      icon: BrainCircuit,
      accent: colors.amber[400],
      desktop: { x: 818, y: 470 },
      mobile: { x: 246, y: 318 },
    },
  ],
  intelligenceCards: [
    {
      id: 'efficiency',
      title: '订单与交付',
      value: '订单明细与送货进度一起查看',
      description: '按采购周期查询订单，了解已送与待送情况。',
      accent: colors.cyan[400],
      desktop: { x: 748, y: 78 },
    },
    {
      id: 'insight',
      title: '月度对账',
      value: '采购、收款与余额按月核对',
      description: '查看月度账单流水，核对往来账务记录。',
      accent: colors.amber[400],
      desktop: { x: 188, y: 424 },
    },
    {
      id: 'cadence',
      title: '先送货结算',
      value: '先送货记录与结算状态清晰可查',
      description: '只读查看贵司先送货单据与待结算信息。',
      accent: colors.cyan[300],
      desktop: { x: 596, y: 442 },
    },
  ],
  networkHubPoint: {
    desktop: { x: 438, y: 88 },
    mobile: { x: 170, y: 92 },
  },
};

export function buildCurvePath(from: Point, to: Point) {
  const deltaX = to.x - from.x;
  const controlOffset = Math.max(30, Math.abs(deltaX) * 0.22);
  const lift = from.y > to.y ? -42 : 34;

  return `M ${from.x} ${from.y} C ${from.x + controlOffset} ${from.y + lift}, ${to.x - controlOffset} ${to.y - lift}, ${to.x} ${to.y}`;
}

interface DesktopSceneScaleInput {
  availableWidth: number;
  viewportHeight: number;
  sceneAreaHeight: number;
  baseSceneWidth: number;
  baseSceneHeight: number;
}

export function calculateDesktopSceneScale({
  availableWidth,
  viewportHeight,
  sceneAreaHeight,
  baseSceneWidth,
  baseSceneHeight,
}: DesktopSceneScaleInput) {
  const widthScale = availableWidth > 0 ? availableWidth / baseSceneWidth : 1;
  const desktopSceneViewportHeight = Math.max(420, sceneAreaHeight - 8);
  const heightScale = desktopSceneViewportHeight / baseSceneHeight;
  const maxDesktopSceneScale =
    viewportHeight >= 1900 ? 1.3 : viewportHeight >= 1300 ? 1.16 : 1.04;

  return Number(
    Math.min(maxDesktopSceneScale, widthScale, heightScale).toFixed(2),
  );
}
