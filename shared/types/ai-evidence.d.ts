/** 服务端实际查询生成的依据；不接受模型提供的链接或数据行。 */
export interface AIEvidence {
  kind?: "scope" | "query";
  id: string;
  title: string;
  queriedAt: string;
  period?: { startDate: string; endDate: string };
  scope: string;
  rows: Array<Record<string, string | number | null>>;
  links: Array<{ label: string; path: string }>;
  truncated: boolean;
}
export interface AIProvenance {
  analysisId: string;
  startedAt: string;
  generatedAt: string;
  sources: AIEvidence[];
  limitations: string[];
}
