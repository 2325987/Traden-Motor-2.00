import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, normalizeEmail, validateRegistration, verifyPassword } from './auth-utils.mjs';

test('normalizes email and validates minimum registration data', () => {
  assert.equal(normalizeEmail('  ANA@EXAMPLE.COM '), 'ana@example.com');
  assert.deepEqual(validateRegistration({
    name: ' Ana Solís ',
    email: 'ANA@example.com',
    password: 'a long passphrase'
  }), {
    name: 'Ana Solís',
    email: 'ana@example.com',
    password: 'a long passphrase'
  });
  assert.throws(() => validateRegistration({ name: 'A', email: 'bad', password: 'short' }));
});

test('stores a salted password hash and verifies it without keeping plaintext', async () => {
  const password = 'correct horse battery';
  const hash = await hashPassword(password);
  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('incorrect password', hash), false);
  assert.equal(await verifyPassword(password, 'invalid-hash'), false);
});
