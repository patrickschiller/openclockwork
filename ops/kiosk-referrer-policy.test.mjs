import test from 'node:test';
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const opsDir = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = join(opsDir, 'nginx.conf.template');
const IPAD_PATH = join(opsDir, 'nginx-ipad.conf');

// WebKit only sends a non-null Origin on same-origin POSTs when the
// referrer policy permits an origin. The kiosk shell must therefore emit
// "strict-origin" (never "no-referrer") and the LAN edge must drop the
// upstream header so the browser sees exactly one Referrer-Policy.

/** Remove nginx comments (# to end of line) while respecting quoted values. */
function stripNginxComments(source) {
  const out = [];
  let quote = null;
  let escaped = false;
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (escaped) {
      out.push(ch);
      escaped = false;
      i += 1;
      continue;
    }
    if (quote !== null) {
      out.push(ch);
      if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out.push(ch);
      i += 1;
      continue;
    }
    if (ch === '#') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    out.push(ch);
    i += 1;
  }
  return out.join('');
}

/** Return the body of the single "location = /kiosk" block, comments removed. */
function extractKioskLocation(source) {
  const text = stripNginxComments(source);
  const declaration = /location[ \t]+=[ \t]+\/kiosk[ \t]*\{/g;
  const matches = [...text.matchAll(declaration)];
  assert.equal(
    matches.length,
    1,
    'expected exactly one "location = /kiosk" block',
  );
  const open = matches[0].index + matches[0][0].length - 1;
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote !== null) {
      if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  assert.fail('unterminated "location = /kiosk" block');
}

/** Normalized directive lines of a location body (indentation ignored). */
function directiveLines(body) {
  return body
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

function matchLines(lines, pattern) {
  return lines.filter((line) => pattern.test(line));
}

function parseReferrerPolicyDirectives(lines) {
  return matchLines(lines, /^add_header Referrer-Policy /).map((line) => {
    const parsed = /^add_header Referrer-Policy "([^"]*)"( always)?;$/.exec(
      line,
    );
    assert.ok(
      parsed,
      `malformed Referrer-Policy directive: ${line}`,
    );
    return { value: parsed[1], always: parsed[2] === ' always' };
  });
}

test('kiosk location extraction ignores comments and sibling locations', () => {
  const body = extractKioskLocation(`
server {
    # add_header Referrer-Policy "no-referrer" always;
    location = /kiosk.webmanifest {
        add_header Referrer-Policy "no-referrer" always;
    }
    location = /kiosk {
        # add_header Referrer-Policy "no-referrer" always;
        add_header Referrer-Policy "strict-origin" always;
        proxy_pass http://web:8080; # trailing comment
    }
}
`);
  const referrer = parseReferrerPolicyDirectives(directiveLines(body));
  assert.deepEqual(referrer, [{ value: 'strict-origin', always: true }]);
});

for (const [label, path] of [
  ['web template', TEMPLATE_PATH],
  ['iPad edge', IPAD_PATH],
]) {
  test(`${label}: kiosk emits exactly one active strict-origin Referrer-Policy`, async () => {
    const body = extractKioskLocation(await readFile(path, 'utf8'));
    const referrer = parseReferrerPolicyDirectives(directiveLines(body));
    assert.equal(
      referrer.length,
      1,
      'the kiosk location must add_header Referrer-Policy exactly once',
    );
    assert.equal(referrer[0].value, 'strict-origin');
    assert.equal(
      referrer[0].always,
      true,
      'the Referrer-Policy header must carry the always flag',
    );
  });

  test(`${label}: kiosk disables access logging and caching`, async () => {
    const body = extractKioskLocation(await readFile(path, 'utf8'));
    const lines = directiveLines(body);
    assert.equal(
      matchLines(lines, /^access_log off;$/).length,
      1,
      'the pairing credential must never reach the access log',
    );
    const cacheControl = matchLines(
      lines,
      /^add_header Cache-Control "no-store[^"]*"( always)?;$/,
    );
    assert.equal(cacheControl.length, 1);
    assert.match(cacheControl[0], /^add_header Cache-Control "no-store/);
  });
}

test('iPad edge hides the upstream Referrer-Policy exactly once', async () => {
  const body = extractKioskLocation(await readFile(IPAD_PATH, 'utf8'));
  const lines = directiveLines(body);
  const hidden = matchLines(lines, /^proxy_hide_header Referrer-Policy;$/);
  assert.equal(
    hidden.length,
    1,
    'the proxy must drop the upstream header so the kiosk emits exactly one',
  );
});