interface ExpenseCategoryLabel {
  name: string;
}

const CATEGORY_COLOR_RULES: Array<{ pattern: RegExp; color: string }> = [
  { pattern: /حقوق|دستمزد|مزایا/, color: '#2563eb' },
  { pattern: /اجاره/, color: '#ea580c' },
  { pattern: /خرید|کالا|مواداولیه/, color: '#0f766e' },
  { pattern: /بازاریابی|تبلیغ|آگهی/, color: '#7e22ce' },
  { pattern: /اداری|دفتری/, color: '#15803d' },
  { pattern: /سایر|متفرقه|بدون هزینه/, color: '#64748b' }
];

const CHART_PALETTE = [
  '#2563eb',
  '#ea580c',
  '#0f766e',
  '#7e22ce',
  '#15803d',
  '#64748b',
  '#0891b2',
  '#be123c',
  '#a16207',
  '#4338ca',
  '#0e7490',
  '#a21caf'
];

export const resolveExpenseCategoryColors = (
  categories: readonly ExpenseCategoryLabel[]
): string[] => {
  const preferredColors = categories.map(category => {
    const normalizedName = category.name.replace(/[\s\u200c]/g, '');
    return CATEGORY_COLOR_RULES.find(rule => rule.pattern.test(normalizedName))?.color;
  });
  const reservedColors = new Set(preferredColors.filter((color): color is string => Boolean(color)));
  const usedColors = new Set<string>();

  return preferredColors.map(preferredColor => {
    if (preferredColor && !usedColors.has(preferredColor)) {
      usedColors.add(preferredColor);
      return preferredColor;
    }

    const color = CHART_PALETTE.find(candidate =>
      !usedColors.has(candidate) && !reservedColors.has(candidate)
    ) ?? CHART_PALETTE.find(candidate => !usedColors.has(candidate)) ?? CHART_PALETTE[0];
    usedColors.add(color);
    return color;
  });
};
