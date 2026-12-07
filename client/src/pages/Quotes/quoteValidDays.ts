export interface QuoteValidDaysInitState {
  isEdit: boolean;
  hasAppliedDefault: boolean;
  validDays: number | null;
}

export const shouldInitializeQuoteValidDays = ({
  isEdit,
  hasAppliedDefault,
  validDays,
}: QuoteValidDaysInitState) => !(isEdit || hasAppliedDefault || validDays !== null);

export const resolveQuoteValidDaysDefault = (quoteValidDays: number) =>
  (quoteValidDays > 0 ? quoteValidDays : null);
