# Lexar · proyecto web con backend

Prototipo web en HTML, CSS y JavaScript con un backend Node.js/Express. La persistencia local se guarda en `storage/db.json`, creado al iniciar.

## Ejecutar en VS Code

1. Instala Node.js 20 o superior.
2. Abre esta carpeta en VS Code y una terminal integrada.
3. Ejecuta `npm install`.
4. Copiá `.env.example` como `.env` y cambia `ADMIN_PASSWORD` y `SESSION_SECRET`.
5. Ejecuta `npm start` y abrí <http://localhost:3000>.
6. Para ingresar al panel, utiliza las credenciales configuradas en `.env`; desde la misma pantalla se pueden crear cuentas con nombre, apellido y correo electrónico. Cada cuenta incluye un código de usuario y una pantalla de perfil.

## API incluida

- Sesión: `POST /api/auth/ingresar`, `POST /api/auth/registrar`, `GET /api/auth/salir`, `GET /api/me`.
- Usuario autenticado: `POST /api/depositos`, `POST /api/retiros`, `POST /api/compras`.
- Administrador autenticado: consulta y resolución de depósitos/retiros, activación de equipos y ajustes en `/api/admin/...`.

El catálogo del navegador sigue siendo `data/alquileres.js`; el estado administrativo y el stock se inicializan desde allí en `storage/db.json`. Los usuarios empiezan con saldo cero. El backend no procesa pagos reales ni transferencias bancarias. La base JSON y la sesión en memoria están pensadas para desarrollo local, no para operar fondos ni publicar en producción.

La interfaz mantiene las tipografías del proyecto y usa la paleta Lima/negro/blanco. Incluye ticker, actividad visual, cuenta regresiva de cifras, reveals y CTA fija; el movimiento visual queda activo en la interfaz publicada, mientras el diseño se adapta a móviles y escritorio. El diseño se adapta a móviles y escritorio.
