import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const SCRYPT_OPTIONS = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const PASSWORD_HASH_BYTES = 64;
let dummyPasswordHash;

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function validateRegistration(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('El formulario no tiene un formato válido.');
  }
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = normalizeEmail(input.email);
  const password = input.password;
  if (name.length < 2 || name.length > 100) {
    throw new Error('El nombre completo debe tener entre 2 y 100 caracteres.');
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Ingrese un correo electrónico válido.');
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128 || !password.trim()) {
    throw new Error('La contraseña debe tener entre 12 y 128 caracteres.');
  }
  return { name, email, password };
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derivedKey = await scrypt(password, salt, PASSWORD_HASH_BYTES, SCRYPT_OPTIONS);
  return `${salt.toString('base64url')}.${Buffer.from(derivedKey).toString('base64url')}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string') {
    return false;
  }
  const parts = typeof storedHash === 'string' ? storedHash.split('.') : [];
  const salt = parts.length === 2 ? Buffer.from(parts[0], 'base64url') : Buffer.alloc(0);
  const expected = parts.length === 2 ? Buffer.from(parts[1], 'base64url') : Buffer.alloc(0);
  const validHash = salt.length === 16 && expected.length === PASSWORD_HASH_BYTES;
  const workingSalt = validHash ? salt : Buffer.alloc(16, 0x5a);
  const derivedKey = Buffer.from(await scrypt(password, workingSalt, PASSWORD_HASH_BYTES, SCRYPT_OPTIONS));
  if (!validHash) {
    return false;
  }
  return timingSafeEqual(derivedKey, expected);
}
