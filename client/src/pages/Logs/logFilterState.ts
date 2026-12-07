import dayjs, { type Dayjs } from 'dayjs';
import type { SystemLogFilterOptions, SystemLogQueryParams } from '../../services/logs';

export type LogDateRange = [Dayjs, Dayjs] | null;

export interface LogFilters {
  moduleKeyword: string;
  actionKeyword: string;
  usernameKeyword: string;
  dateRange: LogDateRange;
}

export const EMPTY_FILTER_OPTIONS: SystemLogFilterOptions = {
  modules: [],
  actions: [],
  usernames: [],
  moduleToActions: {},
  actionToModules: {},
};

export const createDefaultRange = (): [Dayjs, Dayjs] => [
  dayjs().subtract(7, 'day').startOf('day'),
  dayjs().endOf('day'),
];

export const createDefaultLogFilters = (): LogFilters => ({
  moduleKeyword: '',
  actionKeyword: '',
  usernameKeyword: '',
  dateRange: createDefaultRange(),
});

export const cloneLogFilters = (filters: LogFilters): LogFilters => ({
  ...filters,
  dateRange: filters.dateRange ? [filters.dateRange[0], filters.dateRange[1]] : null,
});

export const areDateRangesEqual = (left: LogDateRange, right: LogDateRange) => {
  if (!left && !right) {
    return true;
  }

  if (!left || !right) {
    return false;
  }

  return left[0].valueOf() === right[0].valueOf() && left[1].valueOf() === right[1].valueOf();
};

export const areLogFiltersEqual = (left: LogFilters, right: LogFilters) =>
  left.moduleKeyword === right.moduleKeyword &&
  left.actionKeyword === right.actionKeyword &&
  left.usernameKeyword === right.usernameKeyword &&
  areDateRangesEqual(left.dateRange, right.dateRange);

export const hasPendingLogFilterChanges = (draftFilters: LogFilters, appliedFilters: LogFilters) =>
  !areLogFiltersEqual(draftFilters, appliedFilters);

export const buildSelectOptions = (values: string[]) => values.map((value) => ({ label: value, value }));

export const getNarrowedModuleValues = (
  filterOptions: SystemLogFilterOptions,
  actionKeyword: string,
) => (actionKeyword ? filterOptions.actionToModules[actionKeyword] ?? [] : filterOptions.modules);

export const getNarrowedActionValues = (
  filterOptions: SystemLogFilterOptions,
  moduleKeyword: string,
) => (moduleKeyword ? filterOptions.moduleToActions[moduleKeyword] ?? [] : filterOptions.actions);

export const getNarrowedModuleOptions = (
  filterOptions: SystemLogFilterOptions,
  actionKeyword: string,
) => buildSelectOptions(getNarrowedModuleValues(filterOptions, actionKeyword));

export const getNarrowedActionOptions = (
  filterOptions: SystemLogFilterOptions,
  moduleKeyword: string,
) => buildSelectOptions(getNarrowedActionValues(filterOptions, moduleKeyword));

export const applyModuleFilterDraft = (
  current: LogFilters,
  value: string | undefined,
  filterOptions: SystemLogFilterOptions,
): LogFilters => {
  const nextValue = value ?? '';
  const allowedActions = nextValue
    ? filterOptions.moduleToActions[nextValue] ?? []
    : filterOptions.actions;

  return {
    ...current,
    moduleKeyword: nextValue,
    actionKeyword:
      current.actionKeyword && !allowedActions.includes(current.actionKeyword)
        ? ''
        : current.actionKeyword,
  };
};

export const applyActionFilterDraft = (
  current: LogFilters,
  value: string | undefined,
  filterOptions: SystemLogFilterOptions,
): LogFilters => {
  const nextValue = value ?? '';
  const allowedModules = nextValue
    ? filterOptions.actionToModules[nextValue] ?? []
    : filterOptions.modules;

  return {
    ...current,
    actionKeyword: nextValue,
    moduleKeyword:
      current.moduleKeyword && !allowedModules.includes(current.moduleKeyword)
        ? ''
        : current.moduleKeyword,
  };
};

export const buildAppliedFilterChips = (appliedFilters: LogFilters) => [
  appliedFilters.moduleKeyword ? `模块：${appliedFilters.moduleKeyword}` : '全部模块',
  appliedFilters.actionKeyword ? `操作：${appliedFilters.actionKeyword}` : '全部操作',
  appliedFilters.usernameKeyword ? `操作人：${appliedFilters.usernameKeyword}` : '全部操作人',
  appliedFilters.dateRange
    ? `${appliedFilters.dateRange[0].format('MM-DD')} 至 ${appliedFilters.dateRange[1].format('MM-DD')}`
    : '全部日期',
];

export const buildLogQueryParams = (
  appliedFilters: LogFilters,
  page: number,
  pageSize: number,
): SystemLogQueryParams => ({
  module: appliedFilters.moduleKeyword || undefined,
  action: appliedFilters.actionKeyword || undefined,
  username: appliedFilters.usernameKeyword || undefined,
  startDate: appliedFilters.dateRange?.[0]?.format('YYYY-MM-DD'),
  endDate: appliedFilters.dateRange?.[1]?.format('YYYY-MM-DD'),
  page,
  pageSize,
});

export const buildFilterHintText = (
  optionCount: number,
  emptyText: string,
  availableText: string,
) => (optionCount === 0 ? emptyText : availableText);
