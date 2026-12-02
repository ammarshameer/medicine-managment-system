import {
  CURRENCY_MAP,
  formatCurrency,
  formatCurrencyIntl,
  getCurrencyRevenueRows,
} from './formatCurrency';

describe('formatCurrency', () => {
  it('formats USD with the $ prefix and two decimals by default', () => {
    expect(formatCurrency(1234.5)).toBe('$1,234.50');
    expect(formatCurrency(0)).toBe('$0.00');
  });

  it('uses the configured symbol for other known currencies', () => {
    expect(formatCurrency(500, 'PKR')).toBe('Rs. 500.00');
    expect(formatCurrency(500, 'AED')).toBe('AED 500.00');
    expect(CURRENCY_MAP.GBP.symbol).toBe('£');
  });

  it('falls back to "<CODE> " for unknown currency codes', () => {
    expect(formatCurrency(42, 'XYZ')).toBe('XYZ 42.00');
  });

  it('coerces string amounts and treats non-numeric input as 0', () => {
    expect(formatCurrency('99.9', 'USD')).toBe('$99.90');
    expect(formatCurrency('not-a-number', 'USD')).toBe('$0.00');
    expect(formatCurrency(null, 'USD')).toBe('$0.00');
    expect(formatCurrency(undefined, 'USD')).toBe('$0.00');
  });

  it('rounds to two decimal places', () => {
    expect(formatCurrency(1.0051, 'USD')).toBe('$1.01');
    expect(formatCurrency(1.004, 'USD')).toBe('$1.00');
  });
});

describe('formatCurrencyIntl', () => {
  it('formats a valid ISO currency code with Intl', () => {
    const out = formatCurrencyIntl(1234.5, 'USD');
    expect(out).toContain('1,234.50');
    expect(out).toMatch(/\$/);
  });

  it('falls back to a plain localized number for missing/invalid codes', () => {
    expect(formatCurrencyIntl(1234.5)).toBe('1,234.50');
    expect(formatCurrencyIntl(1234.5, 'usd')).toBe('1,234.50');
    expect(formatCurrencyIntl(1234.5, 'TOOLONG')).toBe('1,234.50');
  });

  it('treats non-numeric amounts as 0', () => {
    expect(formatCurrencyIntl('abc')).toBe('0.00');
  });
});

describe('getCurrencyRevenueRows', () => {
  it('normalizes an array of revenue rows, preferring netTotal over total', () => {
    const rows = getCurrencyRevenueRows([
      { currency: 'USD', netTotal: 120, total: 999 },
      { Currency: 'AED', revenue: 55 },
      { currency: 'PKR', total: 7000 },
    ]);
    expect(rows).toEqual([
      { key: 'USD', code: 'USD', amount: 120 },
      { key: 'AED', code: 'AED', amount: 55 },
      { key: 'PKR', code: 'PKR', amount: 7000 },
    ]);
  });

  it('normalizes a currency map, including object values', () => {
    const rows = getCurrencyRevenueRows({ USD: 10.5, AED: { totalRevenue: 20 } });
    expect(rows).toEqual([
      { key: 'USD', code: 'USD', amount: 10.5 },
      { key: 'AED', code: 'AED', amount: 20 },
    ]);
  });

  it('wraps a legacy scalar as a single code-less row', () => {
    expect(getCurrencyRevenueRows(321)).toEqual([
      { key: 'legacy', code: null, amount: 321 },
    ]);
    expect(getCurrencyRevenueRows('45.5')).toEqual([
      { key: 'legacy', code: null, amount: 45.5 },
    ]);
  });

  it('skips empty candidates and uses the first usable one', () => {
    const rows = getCurrencyRevenueRows([], {}, [{ currency: 'EUR', amount: 9 }]);
    expect(rows).toEqual([{ key: 'EUR', code: 'EUR', amount: 9 }]);
  });

  it('returns a single zero row when nothing usable is given', () => {
    expect(getCurrencyRevenueRows()).toEqual([
      { key: 'empty', code: null, amount: 0 },
    ]);
    expect(getCurrencyRevenueRows(null, undefined, [])).toEqual([
      { key: 'empty', code: null, amount: 0 },
    ]);
  });
});
