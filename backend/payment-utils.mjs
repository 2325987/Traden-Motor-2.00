import { randomBytes } from 'node:crypto';

const COSTA_RICA_PROVINCES = new Set([
  'CR-SJ', 'CR-AL', 'CR-C', 'CR-H', 'CR-G', 'CR-P', 'CR-L'
]);

function requiredText(value, field, maxLength) {
  if (typeof value !== 'string') {
    throw new Error(`${field} es obligatorio.`);
  }
  const text = value.trim();
  if (!text || text.length > maxLength) {
    throw new Error(`${field} es obligatorio y no debe exceder ${maxLength} caracteres.`);
  }
  return text;
}

export function parseCrcAmount(value) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(text)) {
    throw new Error('El monto debe ser un número positivo en colones, con hasta dos decimales.');
  }
  const cents = amountInCents(text);
  if (cents === null || cents <= 0) {
    throw new Error('El monto debe ser mayor que cero.');
  }
  return (cents / 100).toFixed(2);
}

export function amountInCents(value) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) {
    return null;
  }
  const [whole, fraction = ''] = text.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function validateCheckoutInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('La solicitud no tiene el formato esperado.');
  }

  const firstName = requiredText(input.firstName, 'Nombre', 80);
  const lastName = requiredText(input.lastName, 'Apellidos', 100);
  const address = requiredText(input.address, 'Dirección', 200);
  const address2 = typeof input.address2 === 'string' ? input.address2.trim().slice(0, 200) : '';
  const city = requiredText(input.city, 'Cantón', 80);
  const state = requiredText(input.state, 'Provincia', 5).toUpperCase();
  const postalCode = requiredText(input.postalCode, 'Código postal', 5);
  const phone = requiredText(input.phone, 'Teléfono', 30);
  const email = requiredText(input.email, 'Correo electrónico', 254).toLowerCase();

  if (!COSTA_RICA_PROVINCES.has(state)) {
    throw new Error('Seleccione una provincia válida de Costa Rica.');
  }
  if (!/^\d{5}$/.test(postalCode)) {
    throw new Error('El código postal debe tener cinco dígitos.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Ingrese un correo electrónico válido.');
  }
  const phoneDigits = phone.replace(/\D/g, '');
  if (!/^[+()\d\s-]+$/.test(phone) || phoneDigits.length < 8 || phoneDigits.length > 15) {
    throw new Error('Ingrese un teléfono válido.');
  }

  return {
    amount: parseCrcAmount(input.amount),
    firstName,
    lastName,
    address,
    address2,
    city,
    state,
    postalCode,
    phone,
    email
  };
}

export function createOrderNumber() {
  return `TM-${Date.now().toString(36).toUpperCase()}-${randomBytes(16).toString('hex').toUpperCase()}`;
}

export function matchesReportedOrder(reported, orderNumber) {
  const text = String(reported ?? '').trim();
  if (!text || !orderNumber) {
    return false;
  }
  if (text === orderNumber) {
    return true;
  }
  const prefix = text.slice(0, -(orderNumber.length + 1));
  return text.endsWith(`-${orderNumber}`) && /^[A-Za-z0-9]{1,20}$/.test(prefix);
}
