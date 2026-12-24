export const getInvoiceItemColumnWidths = (showDiscount: boolean, showTax: boolean) => {
  const index = 6;
  const quantity = 8;
  const unitPrice = 18;
  const discount = showDiscount ? 14 : 0;
  const tax = showTax ? 8 : 0;
  const total = 18;

  return {
    index,
    description: 100 - index - quantity - unitPrice - discount - tax - total,
    quantity,
    unitPrice,
    discount,
    tax,
    total
  };
};
