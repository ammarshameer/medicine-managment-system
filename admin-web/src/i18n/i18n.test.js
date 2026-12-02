import React from 'react';
import { render, screen, act } from '@testing-library/react';
import translations, { I18nProvider, useTranslation } from './index';

let captured;

const Probe = () => {
  captured = useTranslation();
  return (
    <div>
      <span data-testid="dashboard">{captured.t('Dashboard')}</span>
      <span data-testid="medicines">{captured.t('Medicines')}</span>
      <span data-testid="missing">{captured.t('__no_such_key__')}</span>
      <span data-testid="lang">{captured.lang}</span>
      <span data-testid="rtl">{String(captured.isRTL)}</span>
    </div>
  );
};

beforeEach(() => {
  localStorage.clear();
  captured = undefined;
  document.documentElement.dir = '';
  document.documentElement.lang = '';
});

describe('translations dictionary', () => {
  it('has non-empty English and Arabic dictionaries', () => {
    expect(Object.keys(translations.en).length).toBeGreaterThan(100);
    expect(Object.keys(translations.ar).length).toBeGreaterThan(100);
  });

  it('translates core labels into Arabic and keeps English as identity', () => {
    expect(translations.en['Dashboard']).toBe('Dashboard');
    expect(translations.ar['Dashboard']).toBe('لوحة التحكم');
    expect(translations.ar['Medicines']).toBe('الأدوية');
    expect(translations.ar['Dashboard']).not.toBe(translations.en['Dashboard']);
  });
});

describe('useTranslation outside a provider', () => {
  it('falls back to English, non-RTL, and returns the key for unknown strings', () => {
    render(<Probe />);
    expect(screen.getByTestId('dashboard').textContent).toBe('Dashboard');
    expect(screen.getByTestId('lang').textContent).toBe('en');
    expect(screen.getByTestId('rtl').textContent).toBe('false');
    expect(screen.getByTestId('missing').textContent).toBe('__no_such_key__');
    // setLang is a safe no-op outside the provider
    expect(() => captured.setLang('ar')).not.toThrow();
  });
});

describe('I18nProvider', () => {
  it('defaults to English / LTR and persists nothing but the default language effect', () => {
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(screen.getByTestId('lang').textContent).toBe('en');
    expect(screen.getByTestId('rtl').textContent).toBe('false');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('restores a saved Arabic preference, translates, and switches the document to RTL', () => {
    localStorage.setItem('mms_lang', 'ar');
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(screen.getByTestId('lang').textContent).toBe('ar');
    expect(screen.getByTestId('dashboard').textContent).toBe('لوحة التحكم');
    expect(screen.getByTestId('medicines').textContent).toBe('الأدوية');
    expect(screen.getByTestId('rtl').textContent).toBe('true');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
  });

  it('returns the key itself for strings present in neither dictionary, even in Arabic mode', () => {
    localStorage.setItem('mms_lang', 'ar');
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(screen.getByTestId('missing').textContent).toBe('__no_such_key__');
    expect(captured.t('__another_missing_key__')).toBe('__another_missing_key__');
  });

  it('setLang switches language at runtime and persists the choice', () => {
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    act(() => captured.setLang('ar'));
    expect(screen.getByTestId('dashboard').textContent).toBe('لوحة التحكم');
    expect(localStorage.getItem('mms_lang')).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });
});
