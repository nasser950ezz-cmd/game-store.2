import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, safeEqualHex, money, newMerchantReference } from '../src/security.js';

test('sha256 returns a 64-char hex digest', () => {
  assert.equal(sha256('abc').length, 64);
});
test('constant-time signature comparison rejects malformed values', () => {
  const digest = sha256('abc');
  assert.equal(safeEqualHex(digest, digest), true);
  assert.equal(safeEqualHex(digest, 'bad'), false);
});
test('money formats piasters as EGP decimals', () => {
  assert.equal(money(12345), '123.45');
});
test('merchant references are numeric and distinct-looking', () => {
  const ref = newMerchantReference();
  assert.match(ref, /^[0-9]+$/);
  assert.ok(ref.length >= 15);
});
