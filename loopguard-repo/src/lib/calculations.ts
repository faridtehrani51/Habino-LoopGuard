import { Invoice, InvoiceItem } from '../types';

export interface InvoiceFinancialSummary {
  subtotal: number;
  totalDiscount: number;
  netSubtotal: number;
  totalTax: number;
  grandTotal: number;
  amountPaid: number;
  remainingAmount: number;
}

const nonNegativeFiniteNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

export function resolveInvoiceFinancialSummary(invoice: Partial<Invoice>): InvoiceFinancialSummary {
  const items = (Array.isArray(invoice.items) ? invoice.items : []).map(item => ({
    ...item,
    quantity: nonNegativeFiniteNumber(item?.quantity),
    unitPrice: nonNegativeFiniteNumber(item?.unitPrice),
    discount: nonNegativeFiniteNumber(item?.discount),
    taxRate: nonNegativeFiniteNumber(item?.taxRate)
  }));
  const storedSubtotal = nonNegativeFiniteNumber(invoice.subtotal);
  const storedGrandTotal = nonNegativeFiniteNumber(invoice.grandTotal);
  const storedAmountPaid = nonNegativeFiniteNumber(invoice.amountPaid);
  const storedRemainingAmount = nonNegativeFiniteNumber(invoice.remainingAmount);
  const settledTotal = storedAmountPaid + storedRemainingAmount;
  const storedDiscount = nonNegativeFiniteNumber(invoice.totalDiscount);
  const storedTax = nonNegativeFiniteNumber(invoice.totalTax);
  const fallbackInvoiceTotal = Math.max(storedGrandTotal, settledTotal);
  const itemSubtotal = calculateSubtotal(items);
  const subtotal = items.length > 0 && (
    storedSubtotal <= 0 || Math.abs(storedSubtotal - itemSubtotal) > 0.01
  )
    ? itemSubtotal
    : storedSubtotal > 0
      ? storedSubtotal
      : Math.max(0, fallbackInvoiceTotal - storedTax + storedDiscount);
  const totalDiscount = Math.min(
    subtotal,
    Math.max(
      storedDiscount,
      calculateTotalDiscount(items)
    )
  );
  const netSubtotal = Math.max(0, subtotal - totalDiscount);
  const itemTax = calculateTotalTax(items);
  const taxFromStoredGrandTotal = storedGrandTotal > netSubtotal
    ? storedGrandTotal - netSubtotal
    : 0;
  const taxFromSettlement = settledTotal > netSubtotal
    ? settledTotal - netSubtotal
    : 0;
  const totalTax = storedTax > 0
    ? storedTax
    : itemTax > 0
      ? itemTax
      : Math.max(taxFromStoredGrandTotal, taxFromSettlement);
  const grandTotal = netSubtotal + totalTax;
  const amountPaid = invoice.status === 'paid'
    ? Math.max(grandTotal, storedAmountPaid)
    : storedAmountPaid;

  return {
    subtotal,
    totalDiscount,
    netSubtotal,
    totalTax,
    grandTotal,
    amountPaid,
    remainingAmount: Math.max(0, grandTotal - amountPaid)
  };
}

export function calculateItemTotal(item: InvoiceItem, includeTax = true): number {
  const base = Math.max(0, (item.quantity * item.unitPrice) - (item.discount || 0));
  const tax = includeTax ? base * ((item.taxRate || 0) / 100) : 0;
  return base + tax;
}

export function calculateSubtotal(items: InvoiceItem[]): number {
  return items.reduce((acc, item) => acc + (item.quantity * item.unitPrice), 0);
}

export function calculateTotalDiscount(items: InvoiceItem[]): number {
  return items.reduce((acc, item) => acc + (item.discount || 0), 0);
}

export function applyInvoiceWideDiscount(items: InvoiceItem[], discount: number): InvoiceItem[] {
  const remainingBases = items.map(item =>
    Math.max(0, item.quantity * item.unitPrice - (item.discount || 0))
  );
  const availableDiscount = remainingBases.reduce((total, base) => total + base, 0);
  if (!Number.isFinite(discount) || discount <= 0 || discount > availableDiscount) return items;

  const lastEligibleIndex = remainingBases.reduce(
    (lastIndex, base, index) => base > 0 ? index : lastIndex,
    -1
  );
  let allocatedDiscount = 0;
  return items.map((item, index) => {
    const remainingBase = remainingBases[index];
    if (remainingBase <= 0) return item;

    const itemDiscount = index === lastEligibleIndex
      ? Math.min(remainingBase, discount - allocatedDiscount)
      : Math.min(remainingBase, discount * (remainingBase / availableDiscount));
    allocatedDiscount += itemDiscount;

    return {
      ...item,
      discount: (item.discount || 0) + itemDiscount
    };
  });
}

export function calculateTotalTax(items: InvoiceItem[]): number {
  return items.reduce((acc, item) => {
    const base = Math.max(0, (item.quantity * item.unitPrice) - (item.discount || 0));
    return acc + (base * ((item.taxRate || 0) / 100));
  }, 0);
}

export function calculateTotal(items: InvoiceItem[]): number {
  return items.reduce((acc, item) => acc + calculateItemTotal(item), 0);
}
