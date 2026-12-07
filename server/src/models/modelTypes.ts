export type PersistedDecimal = number | string;

export type WithNumericDecimalCreation<Attributes, DecimalKeys extends keyof Attributes> = Omit<
  Attributes,
  DecimalKeys
> & {
  [Key in DecimalKeys]: number;
};
