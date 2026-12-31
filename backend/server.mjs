import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  hashPassword,
  normalizeEmail,
  validateRegistration,
  verifyPassword
} from './auth-utils.mjs';
import {
  amountInCents,
  createOrderNumber,
  matchesReportedOrder,
  validateCheckoutInput
} from './payment-utils.mjs';
import { getOrder, insertOrder, listOrders, updateOrder } from './orders-store.mjs';
import { addSession, addUser, findSession, findUserByEmail, findUserById, removeSession } from './users-store.mjs';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '127.0.0.1';
const TILOPAY_API = 'https://app.tilopay.com/api/v1';
const ADMIN_PAGE = fileURLToPath(new URL('./admin.html', import.meta.url));
const RETURN_PAGE = fileURLToPath(new URL('./payment-return.html', import.meta.url));
const MAX_BODY_BYTES = 16 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const SESSION_COOKIE = 'tradenmotor_session';
const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;
let cachedApiToken;
let cachedApiTokenExpiresAt = 0;
const failedAdminAttempts = new Map();
const authAttempts = new Map();

class TilopayError extends Error {
  constructor(message, { uncertain = false, status = 502 } = {}) {
    super(message);
    this.uncertain = uncertain;
    this.status = status;
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  response.end(JSON.stringify(body));
}

async function sendHtml(response, filePath) {
  const html = await readFile(filePath);
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
  });
  response.end(html);
}

async function readJsonBody(request) {
  const contentType = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    const error = new Error('La solicitud debe enviarse como JSON.');
    error.status = 415;
    throw error;
  }

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      const error = new Error('La solicitud excede el tamaño permitido.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('El contenido JSON no es válido.');
    error.status = 400;
    throw error;
  }
}

function checkAdminToken(request, response) {
  const expected = process.env.PAYMENT_ADMIN_TOKEN ?? '';
  if (expected.length < 32) {
    sendJson(response, 503, { error: 'Configure PAYMENT_ADMIN_TOKEN con al menos 32 caracteres en backend/.env.' });
    return false;
  }

  const address = request.socket.remoteAddress ?? 'unknown';
  const now = Date.now();
  const attempt = failedAdminAttempts.get(address);
  if (attempt && attempt.until > now && attempt.count >= 8) {
    sendJson(response, 429, { error: 'Demasiados intentos. Espere unos minutos antes de volver a probar.' });
    return false;
  }

  const header = String(request.headers.authorization ?? '');
  const provided = header.startsWith('Bearer ') ? header.slice(7) : '';
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  const valid = expectedBuffer.length === providedBuffer.length
    && timingSafeEqual(expectedBuffer, providedBuffer);

  if (!valid) {
    const next = attempt && attempt.until > now
      ? { count: attempt.count + 1, until: attempt.until }
      : { count: 1, until: now + 5 * 60 * 1000 };
    failedAdminAttempts.set(address, next);
    sendJson(response, 401, { error: 'Clave de administración incorrecta.' });
    return false;
  }

  failedAdminAttempts.delete(address);
  return true;
}

function allowAuthAttempt(request, response) {
  const address = request.socket.remoteAddress ?? 'unknown';
  const now = Date.now();
  const attempt = authAttempts.get(address);
  if (attempt && attempt.until > now && attempt.count >= 20) {
    sendJson(response, 429, { error: 'Demasiados intentos. Espere unos minutos antes de volver a probar.' });
    return false;
  }
  if (authAttempts.size > 10_000) {
    for (const [key, value] of authAttempts) {
      if (value.until <= now) {
        authAttempts.delete(key);
      }
    }
  }
  authAttempts.set(address, attempt && attempt.until > now
    ? { count: attempt.count + 1, until: attempt.until }
    : { count: 1, until: now + 15 * 60 * 1000 });
  return true;
}

function getSessionToken(request) {
  const cookies = String(request.headers.cookie ?? '').split(';');
  const cookie = cookies.map(value => value.trim()).find(value => value.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? cookie.slice(SESSION_COOKIE.length + 1) : '';
}

function setSessionCookie(response, token, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`
  );
}

async function createUserSession(userId, response) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + SESSION_LIFETIME_MS;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  await addSession({ tokenHash, userId, expiresAt });
  setSessionCookie(response, token, Math.floor(SESSION_LIFETIME_MS / 1000));
}

async function getCurrentUser(request) {
  const token = getSessionToken(request);
  if (!token || token.length > 128) {
    return null;
  }
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const session = await findSession(tokenHash);
  if (!session) {
    return null;
  }
  const user = await findUserById(session.userId);
  if (!user) {
    await removeSession(tokenHash);
  }
  return user;
}

function publicUser(user) {
  return { name: user.name, email: user.email };
}

async function handleRegister(request, response) {
  if (!allowAuthAttempt(request, response)) {
    return;
  }
  let details;
  try {
    details = validateRegistration(await readJsonBody(request));
  } catch (error) {
    sendJson(response, error.status ?? 400, { error: error.message });
    return;
  }

  const user = {
    id: randomUUID(),
    name: details.name,
    email: details.email,
    passwordHash: await hashPassword(details.password),
    createdAt: new Date().toISOString()
  };
  if (!await addUser(user)) {
    sendJson(response, 409, { error: 'Ya existe una cuenta con ese correo. Pruebe iniciar sesión.' });
    return;
  }

  await createUserSession(user.id, response);
  sendJson(response, 201, { user: publicUser(user) });
}

async function handleLogin(request, response) {
  if (!allowAuthAttempt(request, response)) {
    return;
  }
  let input;
  try {
    input = await readJsonBody(request);
  } catch (error) {
    sendJson(response, error.status ?? 400, { error: error.message });
    return;
  }

  const email = normalizeEmail(input?.email);
  const password = input?.password;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length > 128) {
    await verifyPassword(typeof password === 'string' ? password : '', null);
    sendJson(response, 401, { error: 'Correo o contraseña incorrectos.' });
    return;
  }
  const user = await findUserByEmail(email);
  if (!await verifyPassword(password, user?.passwordHash)) {
    sendJson(response, 401, { error: 'Correo o contraseña incorrectos.' });
    return;
  }

  await createUserSession(user.id, response);
  sendJson(response, 200, { user: publicUser(user) });
}

async function handleLogout(request, response) {
  const token = getSessionToken(request);
  if (token && token.length <= 128) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await removeSession(tokenHash);
  }
  setSessionCookie(response, '', 0);
  sendJson(response, 200, { ok: true });
}

async function handleCurrentUser(request, response) {
  const user = await getCurrentUser(request);
  sendJson(response, 200, { user: user ? publicUser(user) : null });
}

function getPublicBaseUrl() {
  const value = process.env.PUBLIC_BASE_URL;
  if (!value) {
    const error = new Error('Configure PUBLIC_BASE_URL en backend/.env.');
    error.status = 503;
    throw error;
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    const error = new Error('PUBLIC_BASE_URL debe ser una URL válida.');
    error.status = 503;
    throw error;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    const error = new Error('PUBLIC_BASE_URL debe ser una URL HTTP(S) sin credenciales, consulta ni fragmento.');
    error.status = 503;
    throw error;
  }
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    const error = new Error('En producción, PUBLIC_BASE_URL debe usar HTTPS.');
    error.status = 503;
    throw error;
  }
  return url.origin;
}

function getTilopayCredentials() {
  const credentials = {
    apiuser: process.env.TILOPAY_APIUSER,
    password: process.env.TILOPAY_PASSWORD,
    key: process.env.TILOPAY_KEY
  };
  if (Object.values(credentials).some(value => !value)) {
    const error = new Error('Configure TILOPAY_APIUSER, TILOPAY_PASSWORD y TILOPAY_KEY en backend/.env.');
    error.status = 503;
    throw error;
  }
  return credentials;
}

async function postTilopay(path, payload, token) {
  let response;
  try {
    response = await fetch(`${TILOPAY_API}/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `bearer ${token}` } : {})
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    throw new TilopayError('No se pudo completar la conexión con Tilopay.', {
      uncertain: path === 'processPayment',
      status: 502
    });
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new TilopayError('Tilopay devolvió una respuesta que no se pudo interpretar.', {
      uncertain: path === 'processPayment',
      status: 502
    });
  }
  return { response, data };
}

async function getApiToken() {
  if (cachedApiToken && cachedApiTokenExpiresAt > Date.now() + 60_000) {
    return cachedApiToken;
  }
  const credentials = getTilopayCredentials();
  const { response, data } = await postTilopay('login', {
    apiuser: credentials.apiuser,
    password: credentials.password
  });
  if (!response.ok || typeof data?.access_token !== 'string' || !data.access_token) {
    throw new TilopayError('Tilopay no aceptó las credenciales de API o no respondió correctamente.');
  }
  const expiresIn = Number(data.expires_in);
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new TilopayError('Tilopay devolvió una duración de token inválida.');
  }
  cachedApiToken = data.access_token;
  cachedApiTokenExpiresAt = Date.now() + expiresIn * 1000;
  return cachedApiToken;
}

async function createTilopayLink(orderNumber, details) {
  const credentials = getTilopayCredentials();
  const token = await getApiToken();
  const publicBaseUrl = getPublicBaseUrl();
  const payload = {
    redirect: `${publicBaseUrl}/payment-return`,
    key: credentials.key,
    amount: details.amount,
    currency: 'CRC',
    orderNumber,
    capture: '1',
    billToFirstName: details.firstName,
    billToLastName: details.lastName,
    billToAddress: details.address,
    billToAddress2: details.address2,
    billToCity: details.city,
    billToState: details.state,
    billToZipPostCode: details.postalCode,
    billToCountry: 'CR',
    billToTelephone: details.phone,
    billToEmail: details.email,
    subscription: '0',
    platform: 'api',
    returnData: Buffer.from(orderNumber).toString('base64url'),
    hashVersion: 'V2',
    token_version: 'v2'
  };

  let result;
  try {
    result = await postTilopay('processPayment', payload, token);
  } catch (error) {
    if (error instanceof TilopayError) {
      throw error;
    }
    throw new TilopayError('No se pudo determinar si Tilopay creó el enlace. Revise la orden antes de reintentar.', {
      uncertain: true,
      status: 504
    });
  }

  if (!result.response.ok) {
    throw new TilopayError(`Tilopay respondió con HTTP ${result.response.status}; no se pudo crear el enlace.`, {
      uncertain: result.response.status >= 500,
      status: 502
    });
  }
  if (result.data?.type !== '100' || typeof result.data.url !== 'string') {
    throw new TilopayError('Tilopay no confirmó la creación del formulario de pago.');
  }

  let checkoutUrl;
  try {
    checkoutUrl = new URL(result.data.url);
  } catch {
    throw new TilopayError('Tilopay devolvió una URL de pago inválida.');
  }
  if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'secure.tilopay.com') {
    throw new TilopayError('Tilopay devolvió un dominio de pago no reconocido.');
  }
  return checkoutUrl.toString();
}

async function consultTilopay(orderNumber) {
  const credentials = getTilopayCredentials();
  const token = await getApiToken();
  const { response, data } = await postTilopay('consult', {
    key: credentials.key,
    orderNumber,
    ...(process.env.TILOPAY_MERCHANT_ID ? { merchantId: process.env.TILOPAY_MERCHANT_ID } : {})
  }, token);
  if (!response.ok || data?.type !== '200' || !Array.isArray(data.response)) {
    throw new TilopayError('No se pudo verificar el estado del pago con Tilopay.');
  }
  return data.response;
}

async function checkPaymentStatus(reportedOrderNumber) {
  const orders = await listOrders();
  const order = orders.find(item => matchesReportedOrder(reportedOrderNumber, item.orderNumber));
  if (!order) {
    return null;
  }
  if (['paid', 'test_approved', 'declined', 'review'].includes(order.status)) {
    return order;
  }

  const transactions = await consultTilopay(order.orderNumber);
  const transaction = transactions.find(item => matchesReportedOrder(item.orderNumber, order.orderNumber));
  if (!transaction) {
    return order;
  }

  const code = String(transaction.code ?? '');
  let status = 'pending';
  if (code === '1') {
    const amountMatches = amountInCents(transaction.amount) === amountInCents(order.amount);
    const currencyMatches = String(transaction.currency ?? '').toUpperCase() === order.currency;
    if (!amountMatches || !currencyMatches) {
      status = 'review';
    } else if (String(transaction.environment ?? '').toLowerCase() === 'test') {
      status = 'test_approved';
    } else if (transaction.environment) {
      status = 'paid';
    } else {
      status = 'review';
    }
  } else if (code && code !== '1') {
    status = 'declined';
  }

  return updateOrder(order.orderNumber, {
    status,
    checkedAt: new Date().toISOString()
  });
}

function publicOrder(order) {
  return {
    orderNumber: order.orderNumber,
    amount: order.amount,
    currency: order.currency,
    status: order.status
  };
}

async function handleCreateLink(request, response) {
  if (!checkAdminToken(request, response)) {
    return;
  }
  let details;
  try {
    details = validateCheckoutInput(await readJsonBody(request));
    getTilopayCredentials();
    getPublicBaseUrl();
  } catch (error) {
    sendJson(response, error.status ?? 400, { error: error.message });
    return;
  }

  const orderNumber = createOrderNumber();
  await insertOrder({
    orderNumber,
    amount: details.amount,
    currency: 'CRC',
    status: 'creating',
    createdAt: new Date().toISOString()
  });

  try {
    const checkoutUrl = await createTilopayLink(orderNumber, details);
    const order = await updateOrder(orderNumber, {
      status: 'link_created',
      checkoutUrl,
      linkCreatedAt: new Date().toISOString()
    });
    sendJson(response, 201, {
      orderNumber: order.orderNumber,
      amount: order.amount,
      currency: order.currency,
      checkoutUrl
    });
  } catch (error) {
    const status = error instanceof TilopayError ? error.status : 502;
    await updateOrder(orderNumber, {
      status: error.uncertain ? 'unknown' : 'failed',
      errorAt: new Date().toISOString()
    });
    console.error('Falló la creación de enlace Tilopay.', {
      orderNumber,
      uncertain: Boolean(error.uncertain),
      status
    });
    sendJson(response, status, {
      error: error.uncertain
        ? `Resultado incierto para la orden ${orderNumber}. No vuelva a crear el enlace todavía; verifique la orden en Tilopay.`
        : error.message
    });
  }
}

async function handlePaymentStatus(url, response) {
  const reportedOrderNumber = url.searchParams.get('order') ?? '';
  if (!reportedOrderNumber || reportedOrderNumber.length > 80) {
    sendJson(response, 400, { error: 'Falta un número de orden válido.' });
    return;
  }

  try {
    const order = await checkPaymentStatus(reportedOrderNumber);
    if (!order) {
      sendJson(response, 404, { error: 'No se encontró la orden de pago.' });
      return;
    }
    sendJson(response, 200, publicOrder(order));
  } catch (error) {
    console.error('Falló la verificación del pago con Tilopay.');
    sendJson(response, 502, { error: 'No se pudo verificar el pago. No lo considere confirmado todavía.' });
  }
}

async function handleRequest(request, response) {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (request.method === 'GET' && url.pathname === '/admin') {
    await sendHtml(response, ADMIN_PAGE);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/payment-return') {
    await sendHtml(response, RETURN_PAGE);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/health') {
    sendJson(response, 200, { status: 'ok' });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/auth/register') {
    await handleRegister(request, response);
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/auth/login') {
    await handleLogin(request, response);
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
    await handleLogout(request, response);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/auth/me') {
    await handleCurrentUser(request, response);
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/payment-links') {
    await handleCreateLink(request, response);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/payment-status') {
    await handlePaymentStatus(url, response);
    return;
  }
  sendJson(response, 404, { error: 'Ruta no encontrada.' });
}

const server = createServer((request, response) => {
  handleRequest(request, response).catch(error => {
    console.error('Error interno del backend de pagos.', error instanceof Error ? error.message : 'unknown');
    if (!response.headersSent) {
      sendJson(response, 500, { error: 'Error interno al procesar la solicitud.' });
    } else {
      response.destroy();
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Backend de pagos escuchando en http://${HOST}:${PORT}`);
});
