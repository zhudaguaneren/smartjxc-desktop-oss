export function shouldFetchOptionsForSearch(
  searchText: string,
  fetchOnEmptySearch: boolean,
) {
  return searchText.trim().length > 0 || fetchOnEmptySearch;
}

export function shouldRequestInitialOptionsOnOpen({
  open,
  fetchOnEmptySearch,
  searchText,
}: {
  open: boolean;
  fetchOnEmptySearch: boolean;
  searchText: string;
}) {
  return open && fetchOnEmptySearch && searchText.trim().length === 0;
}

export function mergeSearchSelectOptions<TOption extends { value: number | string }>(
  options: TOption[],
  initialOptions: TOption[],
): TOption[] {
  const values = new Set(options.map((option) => option.value));
  return [
    ...options,
    ...initialOptions.filter((option) => !values.has(option.value)),
  ];
}

export function resolveSearchSelectOptions<
  TOption extends { value: number | string },
>(
  fetchedOptions: TOption[] | null,
  initialOptions: TOption[],
): TOption[] {
  return fetchedOptions === null
    ? initialOptions
    : mergeSearchSelectOptions(fetchedOptions, initialOptions);
}
