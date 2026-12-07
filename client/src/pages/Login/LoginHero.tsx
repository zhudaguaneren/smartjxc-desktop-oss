import desktopBranding from "../../../../shared/desktop-branding.json";
import React from "react";
import { CaretRightOutlined, PauseOutlined } from "@ant-design/icons";
import LoginWarehouseMotion from "./LoginWarehouseMotion";

interface LoginHeroProps {
  systemName: string;
  paused: boolean;
  reduced: boolean;
  onToggleMotion: () => void;
}

export default function LoginHero({
  systemName,
  paused,
  reduced,
  onToggleMotion,
}: LoginHeroProps) {
  const still = paused || reduced;
  const configuredName = systemName.trim();
  const displayName = !configuredName || ["进销存系统", "SmartJXC 智能进销存", "SmartJXC 智能进销存系统"].includes(configuredName) ? desktopBranding.productName : configuredName;
  return (
    <section className="brand-panel warehouse-hero" aria-label="单机进销存">
      <div className="warehouse-stage">
        <div className="warehouse-artwork">
          <img
            className="warehouse-scene"
            src="/login-visuals/warehouse-scene.webp"
            alt="采购、库存、配送与财务的三维仓储示意。"
            loading="eager"
            decoding="async"
            width={2702}
            height={2328}
          />
          {!reduced && <LoginWarehouseMotion />}
        </div>
        <div className="brand-lockup">
          <img className="brand-logo" src="/about-visuals/brand-logo.svg" alt="" />
          <div className="brand-wordmark">
            <strong>{displayName}</strong>
            <span>单机管理 · 本地保存</span>
          </div>
        </div>
        <div className="hero-copy">
          <h1>
            生意有自己的章法，
            <br />
            <em>管理有得力的帮手。</em>
          </h1>
          <p>
            采购、销售、库存与财务，衔接日常业务。
            <br />
            离线处理业务，定期备份并核对往来。
          </p>
        </div>
        <div className="hero-footer">
          <span>清晰易用 · 离线业务 · 本机密码 · 备份恢复</span>
          <button
            type="button"
            className="motion-control"
            onClick={onToggleMotion}
            aria-pressed={paused}
            disabled={reduced}
          >
            {still ? <CaretRightOutlined aria-hidden="true" /> : <PauseOutlined aria-hidden="true" />}{" "}
            {reduced ? "已减少动态效果" : paused ? "播放动效" : "暂停动效"}
          </button>
        </div>
      </div>
    </section>
  );
}
