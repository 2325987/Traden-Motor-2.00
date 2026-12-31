import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amountInCents,
  createOrderNumber,
  matchesReportedOrder,
  parseCrcAmount,
  validateCheckoutInput
} from './payment-utils.mjs';

test('normalizes positive CRC amounts without accepting ambiguous formats', () => {
  assert.equal(parseCrcAmount('1500.5'), '1500.50');
  assert.equal(amountInCents('1500.50'), 150050);
  assert.throws(() => parseCrcAmount('0'), /mayor que cero/);
  assert.throws(() => parseCrcAmount('1.001'), /hasta dos decimales/);
  assert.throws(() => parseCrcAmount('1e3'), /número positivo/);
});

test('validates required Costa Rican billing information and normalizes it', () => {
  const details = validateCheckoutInput({
    amount: '25000',
    firstName: '  Ana  ',
    lastName: ' Solís ',
    address: ' Avenida Central ',
    address2: '',
    city: 'San José',
    state: 'cr-sj',
    postalCode: '10101',
    phone: '+506 8888-1234',
    email: 'ANA@example.com'
  });

  assert.equal(details.amount, '25000.00');
  assert.equal(details.firstName, 'Ana');
  assert.equal(details.state, 'CR-SJ');
  assert.equal(details.email, 'ana@example.com');
  assert.equal(details.address2, '');
});

test('rejects invalid billing fields and creates unique provider-safe order numbers', () => {
  assert.throws(() => validateCheckoutInput({ amount: '100', state: 'XX' }), /Nombre es obligatorio/);
  assert.throws(() => validateCheckoutInput({
    amount: '100', firstName: 'Ana', lastName: 'Solís', address: 'Calle 1',
    city: 'San José', state: 'CR-SJ', postalCode: '1010', phone: '88881234',
    email: 'ana@example.com'
  }), /código postal/i);

  const first = createOrderNumber();
  const second = createOrderNumber();
  assert.match(first, /^TM-[A-Z0-9]+-[A-F0-9]{32}$/);
  assert.notEqual(first, second);
});

test('matches Tilopay merchant-prefixed order numbers only when the full order matches', () => {
  const order = 'TM-ABC-0123456789ABCDEF0123456789ABCDEF';
  assert.equal(matchesReportedOrder(order, order), true);
  assert.equal(matchesReportedOrder(`SHOP01-${order}`, order), true);
  assert.equal(matchesReportedOrder(`SHOP01-${order}X`, order), false);
  assert.equal(matchesReportedOrder('OTHER-ORDER', order), false);
});
