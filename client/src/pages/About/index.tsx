import desktopBranding from '../../../../shared/desktop-branding.json';
import React, { useRef, useState, type PointerEvent } from 'react';
import { Modal } from 'antd';
import { Link } from 'react-router-dom';
import {
  ArrowDownOutlined, ArrowRightOutlined, ArrowUpOutlined, AuditOutlined,
  BarChartOutlined, BookOutlined, CarOutlined, CheckOutlined,
  DatabaseOutlined, DesktopOutlined, FileTextOutlined,
  InboxOutlined, LockOutlined, SafetyCertificateOutlined,
  ShoppingCartOutlined, TeamOutlined, WalletOutlined,
} from '@ant-design/icons';
import { useInterfaceMotion } from '../../hooks/useInterfaceMotion';
import { useAboutMotion } from './useAboutMotion';
import { systemInfo } from './data';
import './About.css';

type FooterDocKey = 'privacy' | 'license';
const footerDocContent = {
  privacy: {
    title: '隐私政策',
    content: [
      '账号、操作日志与业务数据用于业务处理、身份验证和审计追踪。请妥善保管密码与备份文件。',
      '业务数据通过系统配置的数据库保存；导出、备份或分享前，请核实数据传输范围与接收方。',
      '需要查询、导出或清理数据时，请使用系统提供的维护入口，并按适用规定处理。',
    ],
  },
  license: {
    title: '第三方开源许可',
    content: [
      'SmartJXC 采用 GNU 通用公共许可证第 3 版（GPL-3.0-only）。',
      '第三方组件各自适用的许可证与版权声明随相应组件提供。',
      '分发或交付系统时，应保留并履行相关第三方声明与许可义务。',
    ],
  },
};


const businessFlows = [
  {
    key: 'sales', title: '销售履约', eyebrow: 'SALES WORKFLOW', description: '从一份报价，到一笔回款。',
    summary: '把客户需求、订单交付与收款记录串在一起，让每次合作都有清晰的来路与去向。',
    steps: [
      { title: '客户报价', icon: FileTextOutlined, description: '维护报价与客户专属价格，确认需求后将报价转为销售订单。', tags: ['报价管理', '客户专属价格', '报价转销售'] },
      { title: '销售开单', icon: ShoppingCartOutlined, description: '统一记录客户、商品、数量与成交价格，跟进订单状态和业务进度。', tags: ['销售订单', '订单跟踪', '客户资料'] },
      { title: '送货履约', icon: CarOutlined, description: '关联销售业务处理送货，衔接商品出库与交付记录。', tags: ['送货管理', '库存流转', '交付跟踪'] },
      { title: '收款对账', icon: WalletOutlined, description: '关联应收与收款记录，结合销售对账核对往来，让回款有据可查。', tags: ['应收管理', '收款记录', '销售对账'] },
    ],
  },
  {
    key: 'purchase', title: '采购入库', eyebrow: 'PURCHASE WORKFLOW', description: '从一次进货，到库存就绪。',
    summary: '连接供应商、采购单与入库记录，掌握商品流转和付款情况。',
    steps: [
      { title: '采购下单', icon: ShoppingCartOutlined, description: '维护供应商与采购明细，统一管理进货订单，跟进采购进度。', tags: ['供应商管理', '采购订单', '采购跟踪'] },
      { title: '商品入库', icon: InboxOutlined, description: '依据采购业务处理入库，衔接实物收货与库存记录。', tags: ['采购入库', '商品资料', '入库记录'] },
      { title: '库存跟踪', icon: DatabaseOutlined, description: '查看库存数量、出入库流水与库存预警，为后续销售和补货提供依据。', tags: ['库存流水', '库存预警', '补货参考'] },
      { title: '付款结算', icon: WalletOutlined, description: '跟进采购应付与付款记录，让供应商往来和资金支出清晰可查。', tags: ['应付管理', '付款记录', '财务报表'] },
    ],
  },
  {
    key: 'delivery', title: '普通送货', eyebrow: 'DELIVERY WORKFLOW', description: '从销售单安排，按实际批次履约。',
    summary: '核对本次送货明细与可送数量；分批销售按实际送货批次扣减库存。',
    steps: [
      { title: '选择销售单', icon: FileTextOutlined, description: '从销售单进入送货，核对客户、商品与可送数量。', tags: ['销售单', '客户资料', '可送数量'] },
      { title: '保存送货草稿', icon: CarOutlined, description: '填写本次送货明细；保存草稿不扣减库存。', tags: ['送货草稿', '送货明细', '库存不变'] },
      { title: '确认送货', icon: CheckOutlined, description: '记录本次交付；分批销售在确认送货时扣减本批库存。', tags: ['送货确认', '分批扣库', '交付记录'] },
      { title: '查询履约进度', icon: AuditOutlined, description: '查看销售及送货记录，核对已送、待送数量与收款情况。', tags: ['送货进度', '数量核对', '收款查询'] },
    ],
  },
];

const coreModules = [
  { title: '采购', english: 'PURCHASE', icon: ShoppingCartOutlined, description: '连接供应与入库' },
  { title: '销售', english: 'SALES', icon: FileTextOutlined, description: '跟进订单与交付' },
  { title: '库存', english: 'INVENTORY', icon: InboxOutlined, description: '掌握商品的流转' },
  { title: '财务', english: 'FINANCE', icon: WalletOutlined, description: '厘清每一笔往来' },
];

const usageScenes = [
  { title: '经营概览', description: '看记录', detail: '通过仪表盘、普通报表和往来对账，查看业务情况。', icon: BarChartOutlined },
  { title: '日常业务', description: '办业务', detail: '保存采购、销售草稿，确认后跟进库存与收付款。', icon: ShoppingCartOutlined },
  { title: '本地维护', description: '保记录', detail: '使用密码、日志审计和数据备份恢复维护系统。', icon: DesktopOutlined },
];

/** 参考 React Bits SpotlightCard 的指针聚光交互，按本页样式独立实现。 */
function moveSpotlight(event: PointerEvent<HTMLElement>, reducedMotion: boolean) {
  if (reducedMotion || event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const bounds = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty('--spot-x', `${event.clientX - bounds.left}px`);
  event.currentTarget.style.setProperty('--spot-y', `${event.clientY - bounds.top}px`);
}

function BusinessNetwork() {
  return (
    <div className="about-network" aria-label="采购、销售、库存、财务围绕统一业务数据协同">
      <div className="about-network-caption"><span className="about-status-dot" />业务协同网络<span>01 — 04</span></div>
      <div className="about-network-orbit about-network-orbit-outer" aria-hidden="true" />
      <div className="about-network-orbit about-network-orbit-inner" aria-hidden="true" />
      <svg className="about-network-lines" viewBox="0 0 500 400" fill="none" aria-hidden="true">
        <path d="M100 110H180Q205 110 205 140V200H250M400 110H320Q295 110 295 140V200H250M100 295H180Q205 295 205 265V200H250M400 295H320Q295 295 295 265V200H250" stroke="currentColor" strokeWidth="1" />
        <path className="about-network-trace" d="M100 110H180Q205 110 205 140V200H250H295V265Q295 295 320 295H400" stroke="#c6f18c" strokeWidth="2" strokeDasharray="6 12" />
      </svg>
      <svg className="about-network-lines about-network-lines-mobile" viewBox="0 0 500 400" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <path d="M100 80H180Q205 80 205 140V200H250M400 80H320Q295 80 295 140V200H250M100 320H180Q205 320 205 260V200H250M400 320H320Q295 320 295 260V200H250" stroke="currentColor" strokeWidth="1" />
        <path className="about-network-trace" d="M100 80H180Q205 80 205 140V200H250H295V260Q295 320 320 320H400" stroke="#c6f18c" strokeWidth="2" strokeDasharray="6 12" />
      </svg>
      <div className="about-network-hub"><img src="/about-visuals/brand-logo.svg" alt="" /><strong>SmartJXC</strong><span>统一业务 · 数据协同</span></div>
      {coreModules.map(({ title, english, icon: Icon }, index) => (
        <div className={`about-network-node about-network-node-${index}`} key={title}>
          <span className="about-network-node-icon"><Icon /></span><div><strong>{title}</strong><span>{english}</span></div><span className="about-node-dot" />
        </div>
      ))}
      <div className="about-network-bottom"><span><CheckOutlined /> 单据有迹可循</span><span><CheckOutlined /> 数据彼此连接</span></div>
    </div>
  );
}

const About: React.FC = () => {
  const rootRef = useRef<HTMLElement>(null);
  const flowRef = useRef<HTMLElement>(null);
  const [activeFlow, setActiveFlow] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [activeDoc, setActiveDoc] = useState<FooterDocKey | null>(null);
  const reducedMotion = useInterfaceMotion();
  useAboutMotion(rootRef, `${activeFlow}:${activeStep}`, reducedMotion);
  const flow = businessFlows[activeFlow];
  const step = flow.steps[activeStep];
  const StepIcon = step.icon;
  const doc = activeDoc ? footerDocContent[activeDoc] : null;

  return (
    <article ref={rootRef} className="about-page" aria-labelledby="about-title" data-motion={reducedMotion ? 'reduce' : 'normal'}>
      <header className="about-hero">
        <div className="about-hero-top" data-about-enter>
          <div className="about-brand"><img src="/about-visuals/brand-logo.svg" alt="" /><span>{desktopBranding.productName} <small>单机进销存</small></span></div>
          <span className="about-edition about-version">{desktopBranding.version} · {desktopBranding.channel}</span>
        </div>
        <div className="about-hero-grid">
          <div className="about-hero-copy">
            <div className="about-eyebrow" data-about-enter><span /> CONNECT YOUR BUSINESS</div>
            <h1 id="about-title" data-about-enter>让每一笔生意，<br />有序<span className="about-title-accent">流动。</span></h1>
            <p data-about-enter>从采购入库到销售回款，连接商品、资金与人。<br className="about-desktop-break" />让业务在一个平台协同，让经营的脉络清晰可见。</p>
            <div className="about-hero-actions" data-about-enter>
              <button type="button" className="about-primary-button" onClick={() => { flowRef.current?.focus({ preventScroll: true }); flowRef.current?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' }); }}>探索业务全景<ArrowDownOutlined /></button>
              <Link className="about-guide-link" to="/guide">阅读使用指南<ArrowRightOutlined /></Link>
            </div>
            <div className="about-hero-footnote" data-about-enter><span>进 · 销 · 存 · 财</span><i />一体化业务协同平台</div>
          </div>
          <div data-about-enter><BusinessNetwork /></div>
        </div>
        <div className="about-core-strip" data-about-enter>{coreModules.map(({ title, english, description, icon: Icon }, index) => (
          <div className="about-core-item" key={title}><span className="about-core-number">0{index + 1}</span><Icon /><div><h2>{title}<small>{english}</small></h2><p>{description}</p></div></div>
        ))}</div>
      </header>

      <section ref={flowRef} tabIndex={-1} className="about-section about-flow-section" aria-labelledby="about-flow-title" data-about-reveal>
        <div className="about-section-heading"><div><span className="about-section-kicker">01 / CONNECTED WORKFLOWS</span><h2 id="about-flow-title">业务环环相扣，<span>每一步都有着落。</span></h2></div><p>围绕真实经营场景，<br />把分散的工作，连成完整的业务。</p></div>
        <div className="about-flow-switcher" role="group" aria-label="选择业务流程">{businessFlows.map((item, index) => (
          <button type="button" key={item.key} aria-pressed={activeFlow === index} onClick={() => { setActiveFlow(index); setActiveStep(0); }}><span>0{index + 1}</span>{item.title}<ArrowRightOutlined /></button>
        ))}</div>
        <div className="about-flow-canvas">
          <div className="about-flow-summary"><div><span className="about-micro-label">{flow.eyebrow}</span><h3>{flow.description}</h3></div><p>{flow.summary}</p></div>
          <ol className="about-flow-steps" aria-label={`${flow.title}流程`}>{flow.steps.map(({ title, icon: Icon }, index) => (
            <li key={`${flow.key}-${title}`}><button type="button" aria-pressed={activeStep === index} aria-label={`查看${title}`} aria-controls="about-step-detail" onClick={() => setActiveStep(index)}><span className="about-step-number">0{index + 1}</span><Icon /><strong>{title}</strong><span className="about-step-hint">{activeStep === index ? '正在了解' : '查看环节'}<ArrowRightOutlined /></span></button>{index < flow.steps.length - 1 && <span className="about-step-connector" aria-hidden="true"><ArrowRightOutlined /></span>}</li>
          ))}</ol>
          <div id="about-step-detail" className="about-step-detail" aria-live="polite" aria-atomic="true" data-about-flow-content><span className="about-detail-icon"><StepIcon /></span><div><span className="about-micro-label">环节 0{activeStep + 1} / {step.title}</span><p>{step.description}</p></div><div className="about-detail-tags">{step.tags.map(tag => <span key={tag}>{tag}</span>)}</div></div>
          <div className="about-flow-note"><span className="about-status-dot" />业务流程示意 · 点击环节了解功能</div>
        </div>
      </section>

      <section className="about-section" aria-labelledby="about-support-title" data-about-reveal>
        <div className="about-section-heading"><div><span className="about-section-kicker">02 / BEYOND INVENTORY</span><h2 id="about-support-title">日常经营，<span>多一层支持。</span></h2></div><p>从日常开单到查询对账，<br />让业务处理与记录维护衔接起来。</p></div>
        <div className="about-capabilities">
          <div className="about-ai-card about-spotlight" onPointerMove={event => moveSpotlight(event, reducedMotion)}>
            <div className="about-card-topline"><span className="about-icon-tile"><BarChartOutlined /></span><span className="about-outline-badge">经营报表</span></div>
            <h3>让数据，<br />成为经营的参考。</h3><p>查看销售、采购与财务记录，<br />核对库存数量和往来账目。</p>
            <div className="about-ai-insights"><div><BarChartOutlined /><span>销售趋势</span><span className="about-mini-bars" aria-hidden="true">{[25, 42, 34, 58, 48, 72, 64, 90].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</span></div><div><InboxOutlined /><span>库存预警</span><span className="about-insight-label">核对库存数量与预警设置</span></div><div><AuditOutlined /><span>往来对账</span><span className="about-insight-label">核对应收应付与收付款</span></div></div>
            <span className="about-ai-note">业务记录可查询，往来金额可核对。</span>
          </div>
          <div className="about-collaboration-card about-spotlight" onPointerMove={event => moveSpotlight(event, reducedMotion)}>
            <div className="about-card-topline"><span className="about-icon-tile"><TeamOutlined /></span><span className="about-card-index">01 / DAILY BUSINESS</span></div><h3>基础资料与往来，一处查清。</h3><p>维护客户、供应商、商品和分类，沿普通报价、开单与送货流程处理业务。</p><div className="about-capability-tags"><span>客户与供应商</span><span>普通报价</span><span>普通送货</span></div>
          </div>
          <div className="about-security-card about-spotlight" onPointerMove={event => moveSpotlight(event, reducedMotion)}>
            <div className="about-card-topline"><span className="about-icon-tile"><SafetyCertificateOutlined /></span><span className="about-card-index">02 / TRACEABILITY</span></div><h3>每一次操作，都有依据。</h3><p>通过密码验证、操作日志和数据备份恢复，保留维护入口与业务记录。</p><div className="about-security-items"><span><LockOutlined />密码验证</span><span><FileTextOutlined />日志审计</span><span><DatabaseOutlined />数据备份</span></div>
          </div>
        </div>
      </section>

      <section className="about-section about-roles-section" aria-labelledby="about-roles-title" data-about-reveal>
        <div className="about-section-heading"><div><span className="about-section-kicker">03 / DAILY OPERATIONS</span><h2 id="about-roles-title">从日常开单，<span>到记录维护。</span></h2></div></div>
        <div className="about-roles">{usageScenes.map(({ title, description, detail, icon: Icon }) => <div className="about-role" key={title}><Icon /><span>{title}</span><h3>{description}<ArrowUpOutlined /></h3><p>{detail}</p></div>)}</div>
      </section>

      <section className="about-closing" aria-labelledby="about-license-title" data-about-reveal>
        <div><span className="about-section-kicker">SMART BUSINESS. CLEAR PICTURE.</span><h2>业务协同，经营有数。</h2><p>{systemInfo.description}</p></div>
        <div className="about-license">
          <h3 id="about-license-title">开源许可证</h3>
          <p>SmartJXC 采用 GNU 通用公共许可证第 3 版（GPL-3.0-only）。</p>
          <a className="about-agreement-link" href="/system-agreement.html"><BookOutlined />阅读开源许可证<ArrowRightOutlined /></a>
        </div>
      </section>
      <footer className="about-footer"><span>© 2026 朱大官人</span><div><button type="button" onClick={() => setActiveDoc('privacy')}>隐私政策</button><span aria-hidden="true">/</span><button type="button" onClick={() => setActiveDoc('license')}>第三方开源许可</button></div><span className="about-footer-mark">BUILT FOR BUSINESS ↗</span></footer>
      <Modal title={doc?.title} open={activeDoc !== null} onCancel={() => setActiveDoc(null)} footer={null} width={640}>
        {doc?.content.map(line => <p key={line} style={{ lineHeight: 1.8 }}>{line}</p>)}
      </Modal>
    </article>
  );
};
export default About;
