/**
 * Browser mirror of backend/utils/taxEngine.js so offline POS calculates
 * exact VAT Inclusive / VAT Exclusive / Exempt totals and mutually-exclusive
 * (% vs Fixed Value) discounts identically to the server.
 */
export function calculateLocalOrderTax(items = [], business = {}, discount = {}) {
  const taxEnabled = Boolean(
    business?.taxEnabled !== false &&
    business?.TaxEnabled !== false &&
    business?.taxEnabled !== 0 &&
    business?.TaxEnabled !== 0
  );

  const rawTaxRate = business?.taxRate !== undefined ? business.taxRate : business?.TaxRate;
  const taxRate = taxEnabled ? (parseFloat(rawTaxRate) || 0) : 0;

  const rawDiscountPct = parseFloat(discount?.discountPercent) || 0;
  const rawDiscountVal = parseFloat(discount?.discountValue) || 0;

  if (rawDiscountPct < 0 || rawDiscountPct > 100) {
    throw new Error('Discount percentage must be between 0 and 100');
  }
  if (rawDiscountVal < 0) {
    throw new Error('Discount value cannot be negative');
  }
  if (rawDiscountPct > 0 && rawDiscountVal > 0) {
    throw new Error('Cannot apply both percentage discount and fixed value discount at the same time');
  }

  const baseLines = items.map((item) => {
    const qty = parseInt(item.quantity, 10) || 1;
    const price = parseFloat(item.price) || 0;
    const isTaxable = Boolean(
      item.isTaxable !== false &&
      item.IsTaxable !== false &&
      item.isTaxable !== 0 &&
      item.IsTaxable !== 0
    );
    const priceIncludesTax = Boolean(item.priceIncludesTax || item.PriceIncludesTax);
    const rawLineTotal = Math.round(price * qty * 100) / 100;
    return { item, qty, price, isTaxable, priceIncludesTax, rawLineTotal };
  });

  const grossCartTotal = Math.round(
    baseLines.reduce((sum, l) => sum + l.rawLineTotal, 0) * 100
  ) / 100;

  let discountType = 'none';
  let discountPercent = 0;
  let orderDiscountAmount = 0;

  if (rawDiscountPct > 0 && grossCartTotal > 0) {
    discountType = 'percent';
    discountPercent = Math.round(rawDiscountPct * 100) / 100;
    orderDiscountAmount = Math.round(grossCartTotal * (discountPercent / 100) * 100) / 100;
  } else if (rawDiscountVal > 0 && grossCartTotal > 0) {
    discountType = 'value';
    orderDiscountAmount = Math.min(Math.round(rawDiscountVal * 100) / 100, grossCartTotal);
    discountPercent = Math.round((orderDiscountAmount / grossCartTotal) * 10000) / 100;
  }

  let orderSubtotal = 0;
  let orderTaxAmount = 0;
  let allocatedDiscount = 0;
  const processedItems = [];

  for (let i = 0; i < baseLines.length; i++) {
    const { item, qty, price, isTaxable, priceIncludesTax, rawLineTotal } = baseLines[i];

    let lineDiscount = 0;
    if (orderDiscountAmount > 0 && grossCartTotal > 0) {
      if (i === baseLines.length - 1) {
        lineDiscount = Math.round((orderDiscountAmount - allocatedDiscount) * 100) / 100;
      } else {
        lineDiscount = Math.round((orderDiscountAmount * (rawLineTotal / grossCartTotal)) * 100) / 100;
        allocatedDiscount = Math.round((allocatedDiscount + lineDiscount) * 100) / 100;
      }
      lineDiscount = Math.max(0, Math.min(lineDiscount, rawLineTotal));
    }

    const discountedLineRaw = Math.max(0, Math.round((rawLineTotal - lineDiscount) * 100) / 100);
    let lineTax = 0;
    let lineSubtotal = discountedLineRaw;

    if (!taxEnabled || !isTaxable || taxRate <= 0) {
      lineTax = 0;
      lineSubtotal = discountedLineRaw;
    } else if (priceIncludesTax) {
      lineTax = Math.round((discountedLineRaw - (discountedLineRaw / (1 + taxRate))) * 100) / 100;
      lineSubtotal = Math.round((discountedLineRaw - lineTax) * 100) / 100;
    } else {
      lineTax = Math.round(discountedLineRaw * taxRate * 100) / 100;
      lineSubtotal = discountedLineRaw;
    }

    orderTaxAmount += lineTax;
    orderSubtotal += lineSubtotal;

    processedItems.push({
      ...item,
      medicineId: item.medicineId || item.id,
      quantity: qty,
      price,
      isTaxable,
      priceIncludesTax,
      lineDiscount: Math.round(lineDiscount * 100) / 100,
      lineSubtotal: Math.round(lineSubtotal * 100) / 100,
      lineTax: Math.round(lineTax * 100) / 100,
      lineTotal: Math.round((lineSubtotal + lineTax) * 100) / 100
    });
  }

  orderSubtotal = Math.round(orderSubtotal * 100) / 100;
  orderTaxAmount = Math.round(orderTaxAmount * 100) / 100;
  const totalAmount = Math.round((orderSubtotal + orderTaxAmount) * 100) / 100;

  return {
    currency: business?.currency || business?.Currency || 'USD',
    grossSubtotal: grossCartTotal,
    subtotal: orderSubtotal,
    discountType,
    discountPercent,
    discountAmount: orderDiscountAmount,
    taxRate,
    taxAmount: orderTaxAmount,
    totalAmount,
    items: processedItems,
    offlineComputed: true
  };
}

