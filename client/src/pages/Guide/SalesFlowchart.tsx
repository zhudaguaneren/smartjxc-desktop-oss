import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowRightOutlined,
  BranchesOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  InfoCircleOutlined,
  MinusOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import {
  calculateFlowchartScale,
  clampFlowchartScale,
  flowScenes,
  flowTabs,
  isFlowSceneId,
  MAX_FLOWCHART_SCALE,
  MIN_FLOWCHART_SCALE,
} from "./flowchartData";
import type { FlowNode, FlowSceneId } from "./flowchartData";

const arrowColors = {
  blue: "var(--flow-line)",
  gold: "var(--gold)",
  green: "var(--green)",
  relation: "var(--flow-relation)",
};

const SalesFlowchart: React.FC = () => {
  const [current, setCurrent] = useState<FlowSceneId>("normal");
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const dragRef = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const previousZoom = useRef(1);
  const resetScroll = useRef(false);
  const alive = useRef(true);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const instanceId = `guide-${useId().replace(/:/g, "")}`;
  const scene = flowScenes[current];
  const selected = scene.nodes.find((item) => item.id === selectedId);
  const helpId = `${instanceId}-help`;
  const panelId = `${instanceId}-panel`;

  useEffect(() => {
    alive.current = true;
    const onFullscreenChange = () =>
      setFullscreen(document.fullscreenElement === panelRef.current);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      alive.current = false;
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    const tabs = [...tabRefs.current];
    document.body.style.overflow = "hidden";
    const closeButton = panelRef.current?.querySelector<HTMLButtonElement>(
      "[data-fullscreen-toggle]",
    );
    closeButton?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [tabindex="0"]',
        ) || [],
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus();
      else
        tabs
          .find((tab) => tab?.getAttribute("aria-selected") === "true")
          ?.focus();
    };
  }, [expanded]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport) {
      if (resetScroll.current) {
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
      } else {
        viewport.scrollLeft *= zoom / previousZoom.current;
        viewport.scrollTop *= zoom / previousZoom.current;
      }
    }
    previousZoom.current = zoom;
    resetScroll.current = false;
  }, [zoom, current]);

  useEffect(() => {
    if (selectedId !== null)
      detailsRef.current?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
  }, [selectedId]);

  const resetViewport = () => {
    resetScroll.current = true;
    if (viewportRef.current) {
      viewportRef.current.scrollLeft = 0;
      viewportRef.current.scrollTop = 0;
    }
  };
  const selectScene = (key: FlowSceneId, focus = false) => {
    resetViewport();
    setCurrent(key);
    setZoom(1);
    setSelectedId(null);
    dragRef.current = null;
    setDragging(false);
    if (focus)
      tabRefs.current[flowTabs.findIndex((tab) => tab.id === key)]?.focus();
  };
  const selectNode = (item: FlowNode) => {
    if (current === "overview" && isFlowSceneId(item.id))
      selectScene(item.id, !expanded && !fullscreen);
    else setSelectedId(item.id);
  };
  const toggleFullscreen = async () => {
    if (document.fullscreenElement === panelRef.current) {
      await document.exitFullscreen();
    } else if (expanded) setExpanded(false);
    else {
      returnFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      try {
        if (!panelRef.current?.requestFullscreen)
          throw new Error("浏览器不支持原生全屏");
        await panelRef.current.requestFullscreen();
      } catch {
        if (alive.current) setExpanded(true);
      }
    }
  };
  const endDrag = () => {
    dragRef.current = null;
    setDragging(false);
  };

  const panel = (
    <section
      ref={panelRef}
      id={panelId}
      className="diagram-panel"
      role={expanded ? "dialog" : "tabpanel"}
      aria-modal={expanded || undefined}
      aria-label={expanded ? `${scene.title}流程图全屏` : undefined}
      aria-labelledby={expanded ? undefined : `${instanceId}-tab-${current}`}
    >
      <div className="diagram-toolbar">
        <div className="diagram-title">
          <span className="status-dot" />
          <h2>{scene.title}</h2>
          <span>{scene.subtitle}</span>
        </div>
        <div className="tools">
          <button
            type="button"
            aria-label="缩小画布"
            title="缩小"
            disabled={zoom <= MIN_FLOWCHART_SCALE}
            onClick={() => setZoom((value) => clampFlowchartScale(value - 0.1))}
          >
            <MinusOutlined aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="恢复原始大小"
            title="恢复 100%"
            onClick={() => {
              resetViewport();
              setZoom(1);
            }}
          >
            <output aria-label="当前缩放">{Math.round(zoom * 100)}%</output>
          </button>
          <button
            type="button"
            aria-label="放大画布"
            title="放大"
            disabled={zoom >= MAX_FLOWCHART_SCALE}
            onClick={() => setZoom((value) => clampFlowchartScale(value + 0.1))}
          >
            <PlusOutlined aria-hidden="true" />
          </button>
          <span className="tool-divider" />
          <button
            type="button"
            onClick={() => {
              const viewport = viewportRef.current;
              if (!viewport) return;
              resetViewport();
              setZoom(
                calculateFlowchartScale({
                  availableWidth: viewport.clientWidth - 24,
                  contentWidth: scene.width,
                }),
              );
            }}
          >
            适应窗口
          </button>
          <button
            type="button"
            data-fullscreen-toggle
            onClick={() => {
              void toggleFullscreen();
            }}
          >
            {fullscreen || expanded ? <FullscreenExitOutlined aria-hidden="true" /> : <FullscreenOutlined aria-hidden="true" />}
            {fullscreen || expanded ? "退出全屏" : "全屏"}
          </button>
        </div>
      </div>
      <div className="canvas-heading">
        <span>{scene.caption}</span>
        <div className="legend">
          <span>
            <i className="cyan" />
            业务动作
          </span>
          <span>
            <i className="gold" />
            判断 / 待处理
          </span>
          <span>
            <i className="green" />
            完成
          </span>
        </div>
      </div>
      <div
        ref={viewportRef}
        data-guide-viewport
        className={`canvas-viewport${dragging ? " dragging" : ""}`}
        tabIndex={0}
        aria-label="可滚动流程画布，点击节点查看说明"
        onPointerDown={(event) => {
          if (
            event.button !== 0 ||
            (event.target instanceof Element && event.target.closest("button"))
          )
            return;
          const viewport = event.currentTarget;
          dragRef.current = {
            x: event.clientX,
            y: event.clientY,
            left: viewport.scrollLeft,
            top: viewport.scrollTop,
          };
          viewport.setPointerCapture(event.pointerId);
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag) return;
          event.currentTarget.scrollLeft = drag.left + drag.x - event.clientX;
          event.currentTarget.scrollTop = drag.top + drag.y - event.clientY;
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        <div
          className="guide-stage"
          data-guide-stage
          style={{ width: scene.width * zoom, height: scene.height * zoom }}
        >
          <div
            className="guide-canvas"
            data-guide-canvas
            style={{
              width: scene.width,
              height: scene.height,
              transform: `scale(${zoom})`,
            }}
          >
            {scene.lanes.map((lane) => (
              <React.Fragment key={lane.title}>
                <div
                  className="lane-bg"
                  style={{
                    left: lane.x,
                    top: lane.y,
                    width: lane.w,
                    height: lane.h,
                  }}
                />
                <div
                  className="lane-label"
                  style={{
                    left: lane.labelX !== undefined ? lane.labelX : lane.x + 12,
                    top: lane.y - 25,
                  }}
                >
                  {lane.title}
                </div>
              </React.Fragment>
            ))}
            <svg
              className="connections"
              width={scene.width}
              height={scene.height}
              viewBox={`0 0 ${scene.width} ${scene.height}`}
              aria-hidden="true"
            >
              <defs>
                {Object.entries(arrowColors).map(([name, color]) => (
                  <marker
                    key={name}
                    id={`${instanceId}-arrow-${name}`}
                    viewBox="0 0 10 10"
                    refX={9}
                    refY={5}
                    markerWidth={6}
                    markerHeight={6}
                    orient="auto-start-reverse"
                  >
                    <path
                      d="M 1 1 L 9 5 L 1 9"
                      fill="none"
                      stroke={color}
                      strokeWidth={1.5}
                    />
                  </marker>
                ))}
              </defs>
              {scene.edges.map((item) => {
                const d = item.points
                  .map(([x, y], index) => `${index ? "L" : "M"} ${x} ${y}`)
                  .join(" ");
                return (
                  <g
                    key={`${item.from}-${item.to}`}
                    data-flow-from={item.from}
                    data-flow-to={item.to}
                    className={`flow-connection ${item.type || "blue"}${selectedId === null ? "" : item.from === selectedId || item.to === selectedId ? " is-related" : " is-muted"}`}
                  >
                    <path
                      d={d}
                      className={`flow-edge ${item.type}`}
                      markerEnd={`url(#${instanceId}-arrow-${item.type || "blue"})`}
                    />
                    <path d={d} className="flow-trace" />
                    <path d={d} pathLength={100} className="flow-particle" />
                    {item.label && item.labelPosition && (
                      <text
                        x={item.labelPosition[0]}
                        y={item.labelPosition[1]}
                        className={`edge-label ${item.type}`}
                        textAnchor="middle"
                      >
                        {item.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            {scene.nodes.map((item, index) => (
              <button
                key={`${current}-${item.id}`}
                type="button"
                data-node-id={item.id}
                className={`flow-node ${item.type}${selectedId === item.id ? " selected" : ""}`}
                style={{ left: item.x, top: item.y, width: item.width, animationDelay: `${index * 28}ms` }}
                aria-label={`${item.title}，${item.subtitle}，${current === "overview" && isFlowSceneId(item.id) ? "查看详细流程" : "查看说明"}`}
                aria-pressed={selectedId === item.id}
                onClick={() => selectNode(item)}
              >
                <strong>{item.title}</strong>
                <small>{item.subtitle}</small>
                <span className="node-index">
                  {String(index + 1).padStart(2, "0")}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="canvas-footer">
        <span>
          <span className="footer-dot" />
          点击节点查看说明
        </span>
        <span>拖动空白处平移 · 支持横向与纵向滚动</span>
      </div>
      <div key={`${current}-${selectedId || "summary"}`} ref={detailsRef} className="node-details" aria-live="polite">
        <div className="detail-icon" aria-hidden="true"><BranchesOutlined /></div>
        <div>
          <div className="detail-kicker">
            {selected ? "节点说明" : "流程要点"}
          </div>
          <strong>{selected ? selected.title : scene.takeaway}</strong>
          <p>
            {selected
              ? selected.detail ||
                `${selected.title}：${selected.subtitle}。沿连线查看前后步骤。`
              : scene.note}
          </p>
        </div>
        {selected && (
          <button
            type="button"
            className="light-button"
            onClick={() => setSelectedId(null)}
          >
            返回流程要点
          </button>
        )}
      </div>
    </section>
  );

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>系统流程图</h1>
          <p>看清单据、库存与资金如何流转。选择业务模式，沿箭头逐步阅读。</p>
        </div>
        <button
          type="button"
          className="light-button"
          aria-expanded={helpOpen}
          aria-controls={helpId}
          onClick={() => setHelpOpen((open) => !open)}
        >
          <InfoCircleOutlined aria-hidden="true" /> 阅读指引
        </button>
      </section>
      <section id={helpId} className="reading-help" hidden={!helpOpen}>
        <strong>如何阅读</strong>
        <span>
          先选择业务模式，再沿实线箭头阅读主流程；金色标示库存判断、补货和差额处理。点击节点查看说明，虚线表示关联关系。可拖动画布空白处，或使用缩放和全屏查看细节。
        </span>
      </section>
      <div className="scene-tabs" role="tablist" aria-label="业务模式">
        {flowTabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${instanceId}-tab-${tab.id}`}
            aria-controls={panelId}
            aria-selected={current === tab.id}
            tabIndex={current === tab.id ? 0 : -1}
            onClick={() => selectScene(tab.id)}
            onKeyDown={(event) => {
              let target: number | undefined;
              if (event.key === "ArrowRight")
                target = (index + 1) % flowTabs.length;
              if (event.key === "ArrowLeft")
                target = (index + flowTabs.length - 1) % flowTabs.length;
              if (event.key === "Home") target = 0;
              if (event.key === "End") target = flowTabs.length - 1;
              if (target !== undefined) {
                event.preventDefault();
                selectScene(flowTabs[target].id, true);
              }
            }}
          >
            <span
              className={
                tab.id === "overview" ? "overview-symbol" : "tab-number"
              }
            >
              {tab.number}
            </span>
            <span>
              <strong>{tab.title}</strong>
              <small>{tab.subtitle}</small>
            </span>
            {tab.id !== "overview" && <span className="tab-arrow" aria-hidden="true"><ArrowRightOutlined /></span>}
          </button>
        ))}
      </div>
      {expanded
        ? createPortal(
            <div className="guide-page guide-fullscreen-shell">{panel}</div>,
            document.body,
          )
        : panel}
    </>
  );
};

export default SalesFlowchart;
