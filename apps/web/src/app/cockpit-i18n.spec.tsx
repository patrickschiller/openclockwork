import { fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../test-utils';
import { catalogs, useI18n } from './i18n';
import { cockpitDe, cockpitEn, cockpitSv } from './cockpit-i18n';
import {
  cockpitHistoryDe,
  cockpitHistoryEn,
  cockpitHistorySv,
} from './cockpit-history-i18n';
import {
  cockpitProxyDe,
  cockpitProxyEn,
  cockpitProxySv,
} from './cockpit-proxy-i18n';
function Labels() {
  const { t, setLocale } = useI18n();
  return (
    <>
      <h1>{t('cockpit.title')}</h1>
      <p>{t('cockpit.status.PartialAbsenceUnknown')}</p>
      <p>{t('cockpit.status.UnknownContract')}</p>
      <p>{t('cockpitHistory.pendingHint')}</p>
      <p>{t('cockpitProxy.absenceHelp')}</p>
      <button onClick={() => setLocale('en')}>English</button>
      <button onClick={() => setLocale('sv')}>Svenska</button>
    </>
  );
}
afterEach(() => vi.restoreAllMocks());
it('has all cockpit status, calendar, proxy and validation labels in all catalogues', () => {
  for (const [de, en, sv] of [
    [cockpitDe, cockpitEn, cockpitSv],
    [cockpitHistoryDe, cockpitHistoryEn, cockpitHistorySv],
    [cockpitProxyDe, cockpitProxyEn, cockpitProxySv],
  ]) {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(sv).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(de)) {
      expect(catalogs.de[key]).toBeTruthy();
      expect(catalogs.en[key]).toBeTruthy();
      expect(catalogs.sv[key]).toBeTruthy();
    }
  }
});
it('switches all safety-relevant domain explanations between German, English and Swedish', () => {
  vi.spyOn(window, 'localStorage', 'get').mockReturnValue({
    getItem: () => 'de',
    setItem: vi.fn(),
  } as unknown as Storage);
  renderWithProviders(<Labels />);
  expect(screen.getByRole('heading').textContent).toBe('Team-Cockpit');
  expect(
    screen.getByText(cockpitDe['cockpit.status.PartialAbsenceUnknown']),
  ).toBeTruthy();
  expect(
    screen.getByText(cockpitProxyDe['cockpitProxy.absenceHelp']),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'English' }));
  expect(screen.getByRole('heading').textContent).toBe('Team cockpit');
  expect(
    screen.getByText(cockpitEn['cockpit.status.UnknownContract']),
  ).toBeTruthy();
  expect(
    screen.getByText(cockpitHistoryEn['cockpitHistory.pendingHint']),
  ).toBeTruthy();
  expect(
    screen.getByText(cockpitProxyEn['cockpitProxy.absenceHelp']),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Svenska' }));
  expect(screen.getByRole('heading').textContent).toBe(
    cockpitSv['cockpit.title'],
  );
  expect(
    screen.getByText(cockpitSv['cockpit.status.UnknownContract']),
  ).toBeTruthy();
  expect(
    screen.getByText(cockpitHistorySv['cockpitHistory.pendingHint']),
  ).toBeTruthy();
  expect(
    screen.getByText(cockpitProxySv['cockpitProxy.absenceHelp']),
  ).toBeTruthy();
});
