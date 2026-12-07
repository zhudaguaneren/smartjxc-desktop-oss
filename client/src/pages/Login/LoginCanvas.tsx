import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Radar,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  LOGIN_CANVAS_SCENE,
  CUSTOMER_PORTAL_LOGIN_CANVAS_SCENE,
  buildCurvePath,
  calculateDesktopSceneScale,
} from './loginCanvasScene.ts';

interface LoginCanvasProps {
  isMobile: boolean;
  systemName?: string;
  variant?: 'staff' | 'customerPortal';
}

const colors = {
  navy: {
    950: '#020817',
    900: '#071526',
    850: '#0b1d36',
    800: '#10284a',
    700: '#183c69',
  },
  cyan: {
    300: '#7dd3fc',
    400: '#38bdf8',
  },
  amber: {
    300: '#f7d48b',
    400: '#f1c15e',
  },
  text: {
    primary: '#f8fbff',
    secondary: 'rgba(226, 238, 255, 0.82)',
    tertiary: 'rgba(191, 214, 255, 0.64)',
  },
};

const titleGlowGradient = 'linear-gradient(92deg, rgba(248,251,255,0.98) 0%, rgba(248,251,255,0.98) 42%, rgba(125,211,252,0.96) 78%, rgba(247,212,139,0.92) 100%)';
const accentGlowGradient = 'linear-gradient(92deg, rgba(125,211,252,1) 0%, rgba(125,211,252,0.96) 58%, rgba(247,212,139,0.96) 100%)';

const CANVAS_COPY = {
  staff: {
    workflowHighlights: ['待办聚合', '审批闭环', '经营趋势', 'AI 洞察'],
    titleLeading: '让协同动作流向更快的',
    titleAccent: '智能决策',
    description: '把待办、审批、报价、送货、仪表盘与 AI 分析收拢到同一条业务流转网络，登录后直接进入经营协同与智能洞察中枢。',
    footerPrimary: '登录后直接进入经营协同与智能决策视图，减少跨模块来回切换。',
    footerSecondary: '协同效率优先，智能决策持续回流到经营动作。',
    scene: LOGIN_CANVAS_SCENE,
  },
  customerPortal: {
    workflowHighlights: ['订单查询', '交付进度', '月度对账', '先送货结算'],
    titleLeading: '让贵司订单与账单一目了然的',
    titleAccent: '客户门户',
    description: '按月度或季度采购周期查看贵司订单与交付进度，查询月度账单和先送货结算记录，合作信息只读查看。',
    footerPrimary: '登录后查看贵司专属订单、送货进度、月度账单与结算信息。',
    footerSecondary: '只读查询合作记录，让订单跟进与账务核对更清晰。',
    scene: CUSTOMER_PORTAL_LOGIN_CANVAS_SCENE,
  },
} as const;

export default function LoginCanvas({
  isMobile,
  systemName,
  variant = 'staff',
}: LoginCanvasProps) {
  const canvasCopy = CANVAS_COPY[variant];
  const scene = canvasCopy.scene;
  const displayName = (systemName || '进销存系统').trim() || '进销存系统';
  const brandMonogram = displayName.charAt(0);
  const sceneWidth = isMobile ? 336 : 860;
  const sceneHeight = isMobile ? 352 : 560;
  const hubPoint = isMobile
    ? scene.networkHubPoint.mobile
    : scene.networkHubPoint.desktop;
  const sceneAreaRef = useRef<HTMLDivElement | null>(null);
  const sceneFrameRef = useRef<HTMLDivElement | null>(null);
  const [viewportHeight, setViewportHeight] = useState(() => (typeof window === 'undefined' ? 1080 : window.innerHeight));
  const [sceneAreaHeight, setSceneAreaHeight] = useState(() => (typeof window === 'undefined' ? sceneHeight : Math.max(sceneHeight, window.innerHeight * 0.42)));
  const [desktopSceneScale, setDesktopSceneScale] = useState(1);
  const desktopSceneViewportHeight = isMobile ? sceneHeight : Math.max(420, sceneAreaHeight - 8);
  const desktopSceneHeight = isMobile ? sceneHeight : Math.round(sceneHeight * desktopSceneScale);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const updateViewportHeight = () => {
      setViewportHeight(window.innerHeight);
    };

    updateViewportHeight();
    window.addEventListener('resize', updateViewportHeight);

    return () => window.removeEventListener('resize', updateViewportHeight);
  }, []);

  useEffect(() => {
    if (isMobile) {
      setSceneAreaHeight(sceneHeight);
      return undefined;
    }

    const sceneArea = sceneAreaRef.current;
    if (!sceneArea) {
      return undefined;
    }

    const updateSceneAreaHeight = () => {
      const nextHeight = sceneArea.clientHeight;
      if (nextHeight <= 0) {
        return;
      }

      setSceneAreaHeight((currentHeight) => (
        Math.abs(currentHeight - nextHeight) < 1 ? currentHeight : nextHeight
      ));
    };

    updateSceneAreaHeight();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSceneAreaHeight);
      return () => window.removeEventListener('resize', updateSceneAreaHeight);
    }

    const resizeObserver = new ResizeObserver(updateSceneAreaHeight);
    resizeObserver.observe(sceneArea);
    window.addEventListener('resize', updateSceneAreaHeight);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateSceneAreaHeight);
    };
  }, [isMobile, sceneHeight]);

  useEffect(() => {
    if (isMobile) {
      setDesktopSceneScale(1);
      return;
    }

    const frame = sceneFrameRef.current;
    if (!frame) {
      return;
    }

    const updateSceneScale = () => {
      const availableWidth = frame.clientWidth;
      const nextScale = calculateDesktopSceneScale({
        availableWidth,
        viewportHeight,
        sceneAreaHeight,
        baseSceneWidth: sceneWidth,
        baseSceneHeight: sceneHeight,
      });

      setDesktopSceneScale((currentScale) => (
        Math.abs(currentScale - nextScale) < 0.01 ? currentScale : nextScale
      ));
    };

    updateSceneScale();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSceneScale);
      return () => window.removeEventListener('resize', updateSceneScale);
    }

    const resizeObserver = new ResizeObserver(updateSceneScale);
    resizeObserver.observe(frame);
    window.addEventListener('resize', updateSceneScale);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateSceneScale);
    };
  }, [isMobile, sceneAreaHeight, sceneHeight, sceneWidth, viewportHeight]);

  const sceneNodes = useMemo(
    () => scene.workflowNodes.map((node) => ({
      ...node,
      point: isMobile ? node.mobile : node.desktop,
    })),
    [isMobile, scene],
  );

  const sceneLinks = useMemo(
    () => sceneNodes.slice(0, -1).map((node, index) => ({
      id: `${node.id}-${sceneNodes[index + 1].id}`,
      accent: node.accent,
      path: buildCurvePath(node.point, sceneNodes[index + 1].point),
    })),
    [sceneNodes],
  );

  const sceneOverlayCards = useMemo(
    () => scene.intelligenceCards.filter((card) => card.id === 'efficiency'),
    [scene],
  );

  const desktopInsightCards = useMemo(
    () => scene.intelligenceCards.filter((card) => card.id !== 'efficiency'),
    [scene],
  );

  return (
    <motion.div
      initial={{ opacity: 0, x: -36 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.85, ease: 'easeOut' }}
      style={{
        flex: isMobile ? 'none' : 1,
        minWidth: 0,
        minHeight: 0,
        height: isMobile ? 'auto' : '100dvh',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: isMobile ? '44px 22px 34px' : 'clamp(28px, 3.5vh, 40px) clamp(36px, 3.6vw, 64px)',
        color: colors.text.primary,
        overflow: 'hidden',
        background: `linear-gradient(140deg, ${colors.navy[950]} 0%, ${colors.navy[900]} 22%, ${colors.navy[850]} 56%, ${colors.navy[700]} 100%)`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(circle at 18% 18%, rgba(34, 211, 238, 0.22) 0%, transparent 36%),
                       radial-gradient(circle at 82% 18%, rgba(216, 163, 77, 0.18) 0%, transparent 28%),
                       radial-gradient(circle at 52% 82%, rgba(56, 189, 248, 0.18) 0%, transparent 34%)`,
          zIndex: 0,
        }}
      />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(rgba(125, 211, 252, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(125, 211, 252, 0.08) 1px, transparent 1px)',
          backgroundSize: isMobile ? '28px 28px' : '46px 46px',
          maskImage: 'linear-gradient(180deg, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.12) 100%)',
          zIndex: 0,
          opacity: 0.35,
        }}
      />

      <motion.div
        animate={{ opacity: [0.2, 0.42, 0.2], scale: [1, 1.08, 1] }}
        transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'absolute',
          right: isMobile ? '-20%' : '-8%',
          top: isMobile ? '-8%' : '-10%',
          width: isMobile ? 260 : 420,
          height: isMobile ? 260 : 420,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(56, 189, 248, 0.42) 0%, transparent 70%)',
          filter: 'blur(70px)',
          zIndex: 0,
        }}
      />

      <motion.div
        animate={{ opacity: [0.18, 0.34, 0.18], scale: [1, 1.12, 1] }}
        transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'absolute',
          left: isMobile ? '-22%' : '-12%',
          bottom: isMobile ? '-18%' : '-22%',
          width: isMobile ? 300 : 520,
          height: isMobile ? 300 : 520,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(216, 163, 77, 0.32) 0%, transparent 72%)',
          filter: 'blur(88px)',
          zIndex: 0,
        }}
      />

      <motion.div
        animate={{ x: isMobile ? [-120, 240] : [-260, 980], opacity: [0, 0.26, 0] }}
        transition={{ duration: 8.6, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.2 }}
        style={{
          position: 'absolute',
          top: isMobile ? 122 : 110,
          left: isMobile ? -150 : -260,
          width: isMobile ? 190 : 340,
          height: isMobile ? 210 : 420,
          background: 'linear-gradient(180deg, rgba(125,211,252,0) 0%, rgba(125,211,252,0.1) 34%, rgba(255,255,255,0.28) 48%, rgba(241,193,94,0.18) 56%, rgba(125,211,252,0) 100%)',
          filter: 'blur(24px)',
          transform: 'skewX(-22deg)',
          mixBlendMode: 'screen',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      <motion.div
        animate={{ x: isMobile ? [180, -60] : [960, 240], opacity: [0, 0.18, 0] }}
        transition={{ duration: 9.8, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.8 }}
        style={{
          position: 'absolute',
          top: isMobile ? 248 : 192,
          left: isMobile ? 140 : 620,
          width: isMobile ? 160 : 260,
          height: isMobile ? 180 : 360,
          background: 'linear-gradient(180deg, rgba(125,211,252,0) 0%, rgba(248,251,255,0.2) 46%, rgba(125,211,252,0.08) 60%, rgba(125,211,252,0) 100%)',
          filter: 'blur(28px)',
          transform: 'skewX(-18deg)',
          mixBlendMode: 'screen',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      <div
        style={{
          position: 'relative',
          zIndex: 2,
          width: '100%',
          maxWidth: isMobile ? '100%' : 'clamp(1080px, 67vw, 1480px)',
          margin: isMobile ? undefined : '0 auto',
          minHeight: 0,
          flex: 1,
          display: 'grid',
          gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'clamp(300px, 21vw, 336px) minmax(0, 1fr)',
          gridTemplateRows: isMobile ? 'auto' : 'auto minmax(0, 1fr) auto',
          rowGap: isMobile ? 18 : 16,
          columnGap: isMobile ? 0 : 'clamp(28px, 2.2vw, 40px)',
          alignContent: 'stretch',
        }}
      >
        <div style={{ minWidth: 0, gridColumn: isMobile ? 'auto' : '1 / -1' }}>
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.55 }}
            style={{
              position: 'relative',
              overflow: 'hidden',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 14,
              marginBottom: isMobile ? 20 : 24,
              padding: isMobile ? '12px 14px' : '15px 20px',
              borderRadius: 26,
              border: '1px solid rgba(255, 255, 255, 0.18)',
              background:
                'linear-gradient(135deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.06) 42%, rgba(255,255,255,0.08) 100%)',
              boxShadow: '0 28px 58px rgba(2, 8, 23, 0.3), inset 0 1px 0 rgba(255,255,255,0.12)',
              backdropFilter: 'blur(22px)',
            }}
          >
            {!isMobile && (
              <motion.div
                animate={{ x: [-120, 280], opacity: [0, 0.34, 0] }}
                transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1 }}
                style={{
                  position: 'absolute',
                  inset: '-10% auto -10% -18%',
                  width: 120,
                  background: 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 46%, rgba(125,211,252,0.14) 100%)',
                  filter: 'blur(8px)',
                  transform: 'skewX(-18deg)',
                  mixBlendMode: 'screen',
                }}
              />
            )}
            <div
              style={{
                width: isMobile ? 42 : 48,
                height: isMobile ? 42 : 48,
                borderRadius: 16,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: isMobile ? 20 : 22,
                fontWeight: 900,
                color: colors.text.primary,
                background:
                  'linear-gradient(145deg, rgba(255,255,255,0.24) 0%, rgba(34, 211, 238, 0.22) 44%, rgba(241, 193, 94, 0.14) 70%, rgba(7, 21, 38, 0.44) 100%)',
                border: '1px solid rgba(255,255,255,0.18)',
                boxShadow: '0 12px 28px rgba(56, 189, 248, 0.24), inset 0 1px 0 rgba(255,255,255,0.18)',
              }}
            >
              {brandMonogram}
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: isMobile ? 19 : 22,
                  fontWeight: 900,
                  letterSpacing: '0.04em',
                  textShadow: '0 0 18px rgba(248,251,255,0.12)',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                }}
                title={displayName}
              >
                {displayName}
              </div>
              <div
                style={{
                  marginTop: 4,
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: '0.28em',
                  color: 'rgba(226, 238, 255, 0.74)',
                  textTransform: 'uppercase',
                }}
              >
                {scene.brandPill}
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.24, duration: 0.6 }}
            style={{ maxWidth: '100%', minWidth: 0 }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: isMobile ? 16 : 14 }}>
              {canvasCopy.workflowHighlights.map((item, index) => (
                <motion.div
                  key={item}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.28 + index * 0.06, duration: 0.35 }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 14px',
                    borderRadius: 999,
                    background: 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.06) 100%)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    color: colors.text.secondary,
                    fontSize: isMobile ? 12 : 13,
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
                    backdropFilter: 'blur(12px)',
                  }}
                >
                  <Sparkles size={14} color={index % 2 === 0 ? colors.cyan[400] : colors.amber[400]} />
                  {item}
                </motion.div>
              ))}
            </div>

            <div style={{ position: 'relative', width: 'fit-content', maxWidth: '100%' }}>
              {!isMobile && (
                <motion.div
                  animate={{ x: [-180, 820], opacity: [0, 0.3, 0] }}
                  transition={{ duration: 6.6, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.4 }}
                  style={{
                    position: 'absolute',
                    top: -28,
                    bottom: -18,
                    left: -120,
                    width: 180,
                    background: 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 42%, rgba(125,211,252,0.18) 100%)',
                    filter: 'blur(10px)',
                    transform: 'skewX(-24deg)',
                    mixBlendMode: 'screen',
                    pointerEvents: 'none',
                  }}
                />
              )}
              <h1
                style={{
                  position: 'relative',
                  margin: 0,
                  maxWidth: '100%',
                  fontSize: isMobile ? 34 : 'clamp(38px, 3.35vw, 58px)',
                  lineHeight: isMobile ? 1.14 : 1.06,
                  letterSpacing: isMobile ? '0.02em' : '-0.015em',
                  fontWeight: 900,
                  textShadow: '0 16px 42px rgba(2, 8, 23, 0.44)',
                  whiteSpace: isMobile ? 'normal' : 'nowrap',
                }}
              >
                <span
                  style={{
                    backgroundImage: titleGlowGradient,
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    backgroundClip: 'text',
                  }}
                >
                  {canvasCopy.titleLeading}
                </span>
                <span
                  style={{
                    marginLeft: 10,
                    backgroundImage: accentGlowGradient,
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    backgroundClip: 'text',
                    textShadow: '0 0 28px rgba(125, 211, 252, 0.22)',
                  }}
                >
                  {canvasCopy.titleAccent}
                </span>
              </h1>
            </div>
            <p
              style={{
                margin: isMobile ? '16px 0 0' : '14px 0 0',
                maxWidth: '100%',
                color: 'rgba(226, 238, 255, 0.8)',
                fontSize: isMobile ? 15 : 'clamp(12px, 0.95vw, 17px)',
                fontWeight: 500,
                lineHeight: isMobile ? 1.75 : 1.6,
                whiteSpace: isMobile ? 'normal' : 'nowrap',
                textShadow: '0 0 18px rgba(56, 189, 248, 0.08)',
              }}
            >
              {canvasCopy.description}
            </p>
            <motion.div
              animate={{ opacity: [0.3, 0.82, 0.3], scaleX: [0.94, 1, 0.94] }}
              transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut' }}
              style={{
                marginTop: isMobile ? 14 : 14,
                width: isMobile ? 140 : 220,
                height: 2,
                borderRadius: 999,
                background: 'linear-gradient(90deg, rgba(125,211,252,0) 0%, rgba(125,211,252,0.85) 26%, rgba(255,255,255,0.9) 50%, rgba(241,193,94,0.82) 74%, rgba(125,211,252,0) 100%)',
                boxShadow: '0 0 26px rgba(125, 211, 252, 0.24)',
                transformOrigin: 'left center',
              }}
            />
          </motion.div>
        </div>

        <div
          ref={sceneAreaRef}
          style={{
            minHeight: isMobile ? 'auto' : 0,
            position: 'relative',
            gridColumn: isMobile ? 'auto' : '2',
            gridRow: isMobile ? 'auto' : '2',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: isMobile ? 'flex-start' : 'center',
          }}
        >
          <div
            style={{
              position: 'relative',
              marginTop: isMobile ? 26 : 0,
              minHeight: 0,
              flex: isMobile ? 'none' : 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: isMobile ? 'flex-start' : 'center',
              paddingBottom: isMobile ? 0 : 12,
            }}
          >
            <div
              ref={sceneFrameRef}
              style={{
                position: 'relative',
                width: '100%',
                maxWidth: sceneWidth,
                height: isMobile ? sceneHeight : desktopSceneHeight,
                maxHeight: isMobile ? sceneHeight : desktopSceneViewportHeight,
                margin: '0 auto',
                overflow: 'visible',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: 0,
                  width: sceneWidth,
                  height: sceneHeight,
                  transform: isMobile ? 'translateX(-50%)' : `translateX(-44%) scale(${desktopSceneScale})`,
                  transformOrigin: 'top center',
                }}
              >
                <svg
                  viewBox={`0 0 ${sceneWidth} ${sceneHeight}`}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    overflow: 'visible',
                  }}
                >
                  {sceneLinks.map((link, index) => (
                    <g key={link.id}>
                      <path
                        d={link.path}
                        fill="none"
                        stroke="rgba(148, 163, 184, 0.18)"
                        strokeWidth={isMobile ? 1.4 : 1.8}
                        strokeLinecap="round"
                      />
                      <motion.path
                        d={link.path}
                        fill="none"
                        stroke={link.accent}
                        strokeWidth={isMobile ? 1.8 : 2.2}
                        strokeLinecap="round"
                        strokeDasharray={isMobile ? '4 16' : '6 22'}
                        initial={{ opacity: 0.3 }}
                        animate={{ strokeDashoffset: [0, -80], opacity: [0.3, 0.95, 0.3] }}
                        transition={{
                          duration: 3.6 + index * 0.35,
                          repeat: Infinity,
                          ease: 'linear',
                          delay: index * 0.12,
                        }}
                      />
                    </g>
                  ))}
                </svg>

                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.62, duration: 0.46 }}
                  style={{
                    position: 'absolute',
                    left: hubPoint.x,
                    top: hubPoint.y,
                    transform: 'translate(-50%, -50%)',
                    padding: isMobile ? '10px 12px' : '10px 14px',
                    borderRadius: 18,
                    border: '1px solid rgba(255,255,255,0.14)',
                    background: 'linear-gradient(135deg, rgba(8, 20, 44, 0.78) 0%, rgba(15, 34, 64, 0.62) 100%)',
                    boxShadow: '0 16px 34px rgba(2, 8, 23, 0.22)',
                    backdropFilter: 'blur(18px)',
                    textAlign: 'center',
                    minWidth: isMobile ? 132 : 156,
                    zIndex: 2,
                  }}
                >
                  <div
                    style={{
                      fontSize: 10,
                      letterSpacing: '0.24em',
                      color: colors.text.tertiary,
                      textTransform: 'uppercase',
                    }}
                  >
                    {scene.hubEyebrow}
                  </div>
                  <div style={{ marginTop: 6, fontSize: isMobile ? 13 : 14, fontWeight: 700 }}>
                    {scene.hubTitle}
                  </div>
                </motion.div>

                {sceneNodes.map((node, index) => {
                  const Icon = node.icon;

                  return (
                    <motion.div
                      key={node.id}
                      initial={{ opacity: 0, scale: 0.82, y: 16 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{ delay: 0.38 + index * 0.1, duration: 0.48, ease: 'easeOut' }}
                      style={{
                        position: 'absolute',
                        left: node.point.x,
                        top: node.point.y,
                        transform: 'translate(-50%, -50%)',
                        zIndex: 3,
                        textAlign: 'center',
                      }}
                    >
                      <motion.div
                        animate={{
                          boxShadow: [
                            `0 0 0 0 rgba(255,255,255,0.02), 0 14px 28px rgba(2, 8, 23, 0.24), 0 0 20px ${node.accent}30`,
                            `0 0 0 1px rgba(255,255,255,0.05), 0 18px 34px rgba(2, 8, 23, 0.28), 0 0 30px ${node.accent}66`,
                            `0 0 0 0 rgba(255,255,255,0.02), 0 14px 28px rgba(2, 8, 23, 0.24), 0 0 20px ${node.accent}30`,
                          ],
                        }}
                        transition={{ duration: 3.2 + index * 0.25, repeat: Infinity, ease: 'easeInOut' }}
                        style={{
                          width: isMobile ? 60 : 70,
                          height: isMobile ? 60 : 70,
                          margin: '0 auto',
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: `1px solid ${node.accent}55`,
                          background:
                            'radial-gradient(circle at 28% 24%, rgba(255,255,255,0.28) 0%, transparent 38%), linear-gradient(145deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.04) 45%, rgba(7, 21, 38, 0.42) 100%)',
                          backdropFilter: 'blur(12px)',
                        }}
                      >
                        <Icon size={isMobile ? 24 : 28} color={node.accent} />
                      </motion.div>
                      <div
                        style={{
                          marginTop: 10,
                          padding: isMobile ? '8px 10px' : '8px 11px',
                          borderRadius: 18,
                          background: 'rgba(7, 21, 38, 0.74)',
                          border: '1px solid rgba(255,255,255,0.08)',
                          boxShadow: '0 12px 24px rgba(2, 8, 23, 0.22)',
                          minWidth: isMobile ? 88 : 100,
                        }}
                      >
                        <div style={{ fontSize: isMobile ? 12 : 13, fontWeight: 700, color: colors.text.primary }}>
                          {node.label}
                        </div>
                        <div style={{ marginTop: 4, fontSize: 10, color: colors.text.tertiary, lineHeight: 1.4 }}>
                          {node.signal}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}

                {!isMobile && sceneOverlayCards.map((card, index) => (
                  <motion.div
                    key={card.id}
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.84 + index * 0.1, duration: 0.45 }}
                    style={{
                      position: 'absolute',
                      left: card.desktop.x,
                      top: card.desktop.y,
                      transform: 'translate(-50%, -50%)',
                      width: 212,
                      padding: '18px 18px 20px',
                      borderRadius: 22,
                      border: '1px solid rgba(255,255,255,0.12)',
                      background: 'linear-gradient(135deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.04) 100%)',
                      boxShadow: '0 18px 36px rgba(2, 8, 23, 0.24)',
                      backdropFilter: 'blur(18px)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: card.accent,
                          boxShadow: `0 0 18px ${card.accent}`,
                        }}
                      />
                      <div style={{ fontSize: 11, letterSpacing: '0.18em', color: card.accent, textTransform: 'uppercase' }}>
                        {card.title}
                      </div>
                    </div>
                    <div style={{ marginTop: 14, fontSize: 20, fontWeight: 700, lineHeight: 1.35 }}>
                      {card.value}
                    </div>
                    <div style={{ marginTop: 10, fontSize: 13, lineHeight: 1.75, color: colors.text.secondary }}>
                      {card.description}
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>

            {isMobile ? (
              <div
                style={{
                  display: 'grid',
                  gap: 12,
                  marginTop: 18,
                }}
              >
                {scene.intelligenceCards.map((card, index) => (
                  <motion.div
                    key={card.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.9 + index * 0.1, duration: 0.4 }}
                    style={{
                      padding: '14px 16px',
                      borderRadius: 20,
                      border: '1px solid rgba(255,255,255,0.12)',
                      background: 'linear-gradient(135deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0.04) 100%)',
                      backdropFilter: 'blur(16px)',
                      boxShadow: '0 14px 28px rgba(2, 8, 23, 0.22)',
                    }}
                  >
                    <div style={{ fontSize: 11, letterSpacing: '0.18em', color: card.accent, textTransform: 'uppercase' }}>
                      {card.title}
                    </div>
                    <div style={{ marginTop: 8, fontSize: 17, fontWeight: 700, lineHeight: 1.35 }}>
                      {card.value}
                    </div>
                    <div style={{ marginTop: 8, fontSize: 12, lineHeight: 1.6, color: colors.text.secondary }}>
                      {card.description}
                    </div>
                  </motion.div>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'clamp(300px, 21vw, 336px) minmax(0, 1fr)',
            gridTemplateRows: isMobile ? 'auto' : 'minmax(0, 1fr) auto auto',
            alignItems: 'start',
            rowGap: isMobile ? 14 : 16,
            columnGap: isMobile ? 0 : 'clamp(28px, 2.2vw, 40px)',
            minWidth: 0,
            minHeight: 0,
            gridColumn: isMobile ? 'auto' : '1 / -1',
            gridRow: isMobile ? 'auto' : '2 / span 2',
          }}
        >
          {!isMobile && (
            <div
              style={{
                display: 'grid',
                gap: 18,
                width: '100%',
                maxWidth: isMobile ? '100%' : 'clamp(300px, 21vw, 336px)',
                gridColumn: isMobile ? 'auto' : '1',
                gridRow: isMobile ? 'auto' : '1',
                alignSelf: isMobile ? 'stretch' : 'end',
              }}
            >
              {desktopInsightCards.map((card, index) => (
                <motion.div
                  key={card.id}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.92 + index * 0.08, duration: 0.42 }}
                  style={{
                    width: '100%',
                    padding: '18px 18px 20px',
                    borderRadius: 22,
                    border: '1px solid rgba(255,255,255,0.12)',
                    background: 'linear-gradient(135deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.04) 100%)',
                    boxShadow: '0 18px 36px rgba(2, 8, 23, 0.24)',
                    backdropFilter: 'blur(18px)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: card.accent,
                        boxShadow: `0 0 18px ${card.accent}`,
                      }}
                    />
                    <div style={{ fontSize: 11, letterSpacing: '0.18em', color: card.accent, textTransform: 'uppercase' }}>
                      {card.title}
                    </div>
                  </div>
                  <div style={{ marginTop: 14, fontSize: 20, fontWeight: 700, lineHeight: 1.35 }}>
                    {card.value}
                  </div>
                  <div style={{ marginTop: 10, fontSize: 13, lineHeight: 1.75, color: colors.text.secondary }}>
                    {card.description}
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.08, duration: 0.45 }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              gridColumn: isMobile ? 'auto' : '1',
              gridRow: isMobile ? 'auto' : '2',
              width: isMobile ? 'auto' : '100%',
              maxWidth: isMobile ? '100%' : 'clamp(300px, 21vw, 336px)',
              marginTop: isMobile ? 18 : 0,
              padding: '10px 14px',
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.1)',
              background: 'rgba(255,255,255,0.06)',
              color: colors.text.secondary,
              backdropFilter: 'blur(12px)',
            }}
          >
            <Radar size={16} color={colors.cyan[300]} />
            <span style={{ fontSize: isMobile ? 12 : 13, flex: 1, minWidth: 0 }}>
              {canvasCopy.footerPrimary}
            </span>
            <Send size={15} color={colors.amber[400]} />
          </motion.div>

          {!isMobile && (
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1.16, duration: 0.45 }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                gridColumn: '1',
                gridRow: '3',
                width: '100%',
                maxWidth: 'clamp(300px, 21vw, 336px)',
                padding: '10px 14px',
                borderRadius: 999,
                border: '1px solid rgba(255,255,255,0.1)',
                background: 'rgba(255,255,255,0.05)',
                backdropFilter: 'blur(12px)',
                color: colors.text.tertiary,
              }}
            >
              <Activity size={16} color={colors.cyan[400]} />
              <span style={{ fontSize: 12, letterSpacing: '0.08em', flex: 1, minWidth: 0 }}>
                {canvasCopy.footerSecondary}
              </span>
            </motion.div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
