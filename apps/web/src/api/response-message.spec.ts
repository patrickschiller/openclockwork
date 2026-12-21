import { afterEach, expect, it } from 'vitest';
import { responseMessage } from './response-message';
const previous = document.documentElement.lang;
afterEach(() => {
  document.documentElement.lang = previous;
});
it.each([
  ['de', 'Berechtigung'],
  ['en-GB', 'permission'],
  ['sv', 'behörighet'],
])('uses the UI locale rather than server prose: %s', (lang, phrase) => {
  document.documentElement.lang = lang;
  expect(responseMessage(403, 'Private diagnostic')).toContain(phrase);
  for (const status of [0, 400, 401, 403, 404, 409, 413, 422, 429, 500]) {
    const visible = responseMessage(status, 'Private diagnostic');
    expect(visible).not.toContain('Private diagnostic');
    expect(visible.length).toBeGreaterThan(10);
  }
});
