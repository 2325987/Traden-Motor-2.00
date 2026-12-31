import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDirectory = join(dirname(fileURLToPath(import.meta.url)), 'data');
const usersPath = join(dataDirectory, 'users.json');
const sessionsPath = join(dataDirectory, 'sessions.json');
let operationQueue = Promise.resolve();

function serialize(operation) {
  const result = operationQueue.then(operation);
  operationQueue = result.catch(() => {});
  return result;
}

async function readArray(filePath) {
  try {
    const raw = await readFile(filePath, 'utf8');
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) {
      throw new Error('El archivo local de cuentas tiene un formato inválido.');
    }
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function writeArray(filePath, value) {
  await mkdir(dataDirectory, { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  await rename(temporaryPath, filePath);
}

export function addUser(user) {
  return serialize(async () => {
    const users = await readArray(usersPath);
    if (users.some(existing => existing.email === user.email)) {
      return false;
    }
    users.push(user);
    await writeArray(usersPath, users);
    return true;
  });
}

export function findUserByEmail(email) {
  return serialize(async () => {
    const users = await readArray(usersPath);
    return users.find(user => user.email === email) ?? null;
  });
}

export function findUserById(id) {
  return serialize(async () => {
    const users = await readArray(usersPath);
    return users.find(user => user.id === id) ?? null;
  });
}

export function addSession(session) {
  return serialize(async () => {
    const sessions = (await readArray(sessionsPath)).filter(item => item.expiresAt > Date.now());
    sessions.push(session);
    await writeArray(sessionsPath, sessions);
  });
}

export function findSession(tokenHash) {
  return serialize(async () => {
    const sessions = await readArray(sessionsPath);
    const session = sessions.find(item => item.tokenHash === tokenHash);
    if (!session) {
      return null;
    }
    if (session.expiresAt <= Date.now()) {
      await writeArray(sessionsPath, sessions.filter(item => item.tokenHash !== tokenHash));
      return null;
    }
    return session;
  });
}

export function removeSession(tokenHash) {
  return serialize(async () => {
    const sessions = await readArray(sessionsPath);
    const remaining = sessions.filter(item => item.tokenHash !== tokenHash);
    if (remaining.length !== sessions.length) {
      await writeArray(sessionsPath, remaining);
    }
  });
}
