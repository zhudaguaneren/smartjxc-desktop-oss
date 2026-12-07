import React, { useId } from "react";

const sceneSource = "/login-visuals/warehouse-scene.webp";

// 局部图层与原图共用坐标：货箱贴合叉面，单据沿纸面透视反馈，车辆保持停靠位置。
export default function LoginWarehouseMotion() {
  const prefix = `warehouse-${useId().replace(/:/g, "")}`;
  const sourceImage = <image href={sceneSource} width="1351" height="1164" />;

  return (
    <svg
      className="warehouse-motion"
      viewBox="0 0 1351 1164"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={`${prefix}-parcel`}>
          <polygon points="203,652 241,637 264,649 264,679 234,690 203,681" />
        </clipPath>
        <clipPath id={`${prefix}-robot`}>
          <polygon points="850,279 864,280 868,300 886,303 896,315 895,339 882,349 886,360 877,367 830,361 823,351 829,337 818,329 820,310 833,299 849,300" />
        </clipPath>
        <clipPath id={`${prefix}-stock`}>
          <polygon points="484,621 596,651 596,730 484,700" />
        </clipPath>
        <clipPath id={`${prefix}-scan`}>
          <rect className="warehouse-stock-sweep" x="482" y="605" width="116" height="18" />
        </clipPath>
        <clipPath id={`${prefix}-purchase-sheet`}>
          <polygon points="130,600 216,575 219,642 137,666" />
        </clipPath>
        <clipPath id={`${prefix}-finance-sheet`}>
          <polygon points="1000,775 1101,801 1088,857 980,830" />
        </clipPath>
        <clipPath id={`${prefix}-truck-body`}>
          <polygon points="1102,560 1219,586 1218,644 1101,618" />
        </clipPath>
        <linearGradient id={`${prefix}-truck-reflection`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c7f4ff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#eefaff" stopOpacity="0.7" />
          <stop offset="1" stopColor="#c7f4ff" stopOpacity="0" />
        </linearGradient>
      </defs>

      <path
        className="warehouse-route warehouse-route-inbound"
        d="M385 661 L426 674 Q443 681 424 692 L365 724 Q344 737 365 746 L459 775 Q477 781 495 773 L541 756"
        pathLength="100"
      />
      <path
        className="warehouse-route warehouse-route-settlement"
        d="M541 756 L520 776 Q500 787 525 798 L711 848 Q741 858 759 845 L827 806"
        pathLength="100"
      />
      <path
        className="warehouse-route warehouse-route-delivery"
        d="M1106 641 L1282 691 Q1309 699 1289 719 L1255 749"
        pathLength="100"
      />

      <g className="warehouse-parcel">
        <svg x="282" y="608" width="43" height="37" viewBox="202 636 63 55">
          <g clipPath={`url(#${prefix}-parcel)`}>{sourceImage}</g>
        </svg>
      </g>
      <g clipPath={`url(#${prefix}-robot)`} className="warehouse-robot-glow">
        {sourceImage}
      </g>
      <g clipPath={`url(#${prefix}-stock)`}>
        <g clipPath={`url(#${prefix}-scan)`} className="warehouse-stock-light">
          {sourceImage}
        </g>
      </g>

      <g clipPath={`url(#${prefix}-purchase-sheet)`} className="warehouse-purchase-feedback">
        {["M152 624 L211 605", "M154 641 L213 621", "M156 657 L214 637"].map((path, index) => (
          <path key={path} d={path} pathLength="100" className="warehouse-document-row"
            style={{ "--document-delay": `${index * 1.2 - 6}s` } as React.CSSProperties} />
        ))}
        {["M142 628 L144 630 L147 624", "M143 643 L145 645 L148 639", "M145 656 L147 658 L150 652"].map((path, index) => (
          <path key={path} d={path} pathLength="100" className="warehouse-document-check"
            style={{ "--document-delay": `${index * 1.2 - 5.7}s` } as React.CSSProperties} />
        ))}
      </g>

      <g className="warehouse-forklift-load">
        <path d="M861 628 L876 633 L890 628 M864 626 L879 631 L891 627"
          className="warehouse-forklift-tines" />
        <svg x="861" y="607" width="30" height="26" viewBox="202 636 63 55">
          <g clipPath={`url(#${prefix}-parcel)`}>{sourceImage}</g>
        </svg>
      </g>

      <g clipPath={`url(#${prefix}-truck-body)`}>
        <path d="M1057 531 L1085 537 L1124 654 L1096 648 Z"
          fill={`url(#${prefix}-truck-reflection)`} className="warehouse-truck-reflection" />
      </g>
      <g className="warehouse-truck-headlights">
        <path d="M1263 657 L1270 659 M1286 649 L1290 646" />
      </g>

      <g clipPath={`url(#${prefix}-finance-sheet)`} className="warehouse-finance-feedback">
        {["M1001 789 L1051 802 M1065 806 L1086 811", "M997 805 L1023 812 M1061 822 L1082 827", "M993 821 L1019 828 M1057 838 L1078 843"].map((path, index) => (
          <path key={path} d={path} pathLength="100" className="warehouse-document-row"
            style={{ "--document-delay": `${index * 1.2 - 2}s` } as React.CSSProperties} />
        ))}
      </g>
    </svg>
  );
}
