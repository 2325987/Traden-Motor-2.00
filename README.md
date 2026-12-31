# TradenMotor 2.00
Abra la carpeta descomprimida en Visual Studio Code con Node.js 24 instalado.
En una terminal ejecute `npm ci` y `npm start` para abrir http://localhost:4200/. Para cuentas y enlaces de pago, inicie también el backend en otra terminal desde `backend` con `npm start`.
Para compilar use npm run build. El sitio estático queda en dist.
Edite los servicios y el catálogo de marcas/tipos de motor en src/main.ts, las ilustraciones SVG originales en public/images, los textos en src/inicio.html y el diseño en src/styles.css.
La portada es ilustrativa. El formulario de cotización prepara texto para copiar, sin almacenar datos ni enviar solicitudes. La sección de pagos ofrece SINPE Móvil y enlaces de tarjeta hospedados por Tilopay; el sitio nunca recoge números ni códigos de tarjetas.

## Cuentas de usuario

El registro es opcional: usa nombre completo, correo como usuario y una contraseña de 12 a 128 caracteres, con confirmación. Al iniciar sesión, nombre y correo se precargan en la cotización. Las contraseñas se guardan como hashes scrypt y la sesión usa una cookie HttpOnly; los datos locales quedan en `backend/data` y no se suben al repositorio. En desarrollo, `proxy.conf.json` envía `/api` al backend local. En producción, configure un proxy HTTPS del mismo origen para `/api`. Esta versión aún no verifica correos ni ofrece recuperación de contraseña.

## Enlaces de pago con tarjeta

El backend de Tilopay está en `backend`. Requiere Node.js 24 o superior y credenciales de API habilitadas por Tilopay.

1. En PowerShell, copie la plantilla y edite el archivo local:

   ```powershell
   cd backend
   Copy-Item .env.example .env
   ```

2. Configure `TILOPAY_APIUSER`, `TILOPAY_PASSWORD` y `TILOPAY_KEY` en `backend/.env`. Genere `PAYMENT_ADMIN_TOKEN` con `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` y ajuste `PUBLIC_BASE_URL` a la URL pública HTTPS del backend cuando lo despliegue. Nunca comparta ni suba ese archivo.
3. Antes de probar, active **modo de prueba** en el panel de Tilopay. Las pruebas y producción usan el mismo host de API; el modo se cambia desde el panel, no desde el código.
4. Inicie el backend con `npm start` desde `backend` y abra `http://localhost:3001/admin`. Después de confirmar una cotización, introduzca su monto y los datos de facturación requeridos para generar el enlace. Envíe ese enlace al cliente; Tilopay aloja el formulario de tarjeta. El backend guarda solo el número de orden, monto, estado y enlace, no los datos de facturación.
5. El cliente vuelve a una pantalla que verifica el estado consultando a Tilopay. No marque el pago como recibido solo por los parámetros de retorno del navegador.

Para verificar la lógica local sin credenciales, ejecute `npm test` dentro de `backend`. El enlace real solo se puede generar con credenciales válidas y una URL de retorno pública accesible. En producción, publique el backend detrás de HTTPS y use almacenamiento persistente con acceso restringido para `backend/data`, que contiene enlaces de pago. Configure en el panel de Tilopay la cuenta donde desea recibir las liquidaciones; el IBAN no se guarda en este proyecto.
