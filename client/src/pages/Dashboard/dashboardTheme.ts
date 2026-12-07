import {
  REPORT_CHART_OVERLAY_COLORS,
  REPORT_CHART_SERIES_COLORS,
  REPORT_KPI_COLORS,
} from '../../constants/reportChartPalette.ts';

export const DASHBOARD_WELCOME_THEME = {
  background: 'var(--management-metric-primary-gradient)',
  shadowToken: 'var(--management-primary-shadow)',
} as const;

export const AI_CHART_THEME = {
  salesForecast: {
    areaColor: REPORT_CHART_OVERLAY_COLORS.primarySoft,
    lineColor: REPORT_KPI_COLORS.primary,
    averageLineColor: REPORT_KPI_COLORS.warning,
  },
  customerInsights: {
    seriesColors: [...REPORT_CHART_SERIES_COLORS],
    primaryColor: REPORT_KPI_COLORS.primary,
    warningColor: REPORT_KPI_COLORS.warning,
    dangerColor: REPORT_KPI_COLORS.danger,
  },
} as const;
