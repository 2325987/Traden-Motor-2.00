import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDirectory = join(dirname(fileURLToPath(import.meta.url)), 'data');
const ordersPath = join(dataDirectory, 'orders.json');
let operationQueue = Promise.resolve();

function serialize(operation) {
  const result = operationQueue.then(operation);
  operationQueue = result.catch(() => {});
  return result;
}

async function readOrders() {
  try {
    const raw = await readFile(ordersPath, 'utf8');
    const orders = JSON.parse(raw);
    if (!Array.isArray(orders)) {
      throw new Error('El archivo local de órdenes tiene un formato inválido.');
    }
    return orders;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function writeOrders(orders) {
  await mkdir(dataDirectory, { recursive: true });
  const temporaryPath = `${ordersPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(orders, null, 2), { encoding: 'utf8', mode: 0o600 });
  await rename(temporaryPath, ordersPath);
}

export function insertOrder(order) {
  return serialize(async () => {
    const orders = await readOrders();
    if (orders.some(existing => existing.orderNumber === order.orderNumber)) {
      throw new Error('Se generó un número de orden duplicado; no se creó otro enlace.');
    }
    orders.push(order);
    await writeOrders(orders);
    return order;
  });
}

export function updateOrder(orderNumber, changes) {
  return serialize(async () => {
    const orders = await readOrders();
    const index = orders.findIndex(order => order.orderNumber === orderNumber);
    if (index < 0) {
      throw new Error('No se encontró la orden que se intentaba actualizar.');
    }
    orders[index] = { ...orders[index], ...changes };
    await writeOrders(orders);
    return orders[index];
  });
}

export function getOrder(orderNumber) {
  return serialize(async () => {
    const orders = await readOrders();
    return orders.find(order => order.orderNumber === orderNumber) ?? null;
  });
}

export function listOrders() {
  return serialize(readOrders);
}
