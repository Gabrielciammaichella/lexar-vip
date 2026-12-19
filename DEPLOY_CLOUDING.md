# Publicar Lexarlift en Clouding

Esta guía publica la aplicación actual en un único Cloud VPS. El flujo de recargas continúa siendo manual: la persona coordina el pago por WhatsApp y gerencia lo aprueba desde el panel.

## Configuración sugerida

- Ubuntu LTS.
- 1 vCore, 2 GB de RAM y 30 GB NVMe para una primera versión de bajo tráfico.
- Activa backups diarios en Clouding. Los backups y snapshots son servicios distintos.
- Usa una sola instancia de Node. El estado actual vive en `storage/db.json`.

Clouding publica esta configuración a 0,011 €/hora, con máximo de 8 €/mes y 4 TB de transferencia incluidos; verifica el precio e IVA en el panel al crearla. Los backups tienen un coste aparte. Referencias: [precios de Clouding](https://clouding.io/) y [backups de Clouding](https://help.clouding.io/hc/es/articles/13127579709852-C%C3%B3mo-activar-los-backups-de-tu-servidor).

## Antes de desplegar

- No subas `storage/db.json` a Git ni lo compartas públicamente. El archivo local se conserva; si quieres mantener sus cuentas, saldos y solicitudes, transfiérelo al servidor de forma privada después de crear una copia de seguridad. Si prefieres iniciar de cero, deja que la aplicación genere una base vacía desde el catálogo.
- El servidor actual persiste los datos en un archivo JSON y usa sesiones en memoria. Mantén una sola instancia de Node. Un reinicio cierra las sesiones activas, aunque los datos del JSON permanecen en disco.
- No procesa pagos reales ni verifica automáticamente transferencias. La aprobación del panel acredita saldos dentro de esta aplicación.
- El repositorio ha tenido versiones de `storage/db.json` en su historial de Git. Ignorar el archivo desde ahora evita nuevas subidas, pero no borra versiones ya publicadas del historial.

## Preparar el VPS

1. Crea el servidor con Ubuntu LTS y copia su IPv4 pública.
2. En el DNS del dominio, apunta `A @` y `A www` a esa IPv4 (o configura `www` como CNAME al dominio raíz).
3. En el firewall de Clouding permite SSH (22) solo desde tu IP si es posible; permite HTTP (80) y HTTPS (443). No expongas el puerto 3000.
4. Instala actualizaciones, Nginx, Node.js LTS, Git y Certbot. Usa Node.js 26 LTS o una LTS posterior compatible con el proyecto.
5. Crea un usuario de sistema `lexar`, clona el repo en `/opt/lexar-vip` y ejecuta `npm ci --omit=dev`.
6. Deja el código propiedad de `root`; permite escritura al usuario `lexar` únicamente en `/opt/lexar-vip/storage`.
7. Crea `/etc/lexar-vip.env` con permisos `600` y estos valores:

   ```dotenv
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=REEMPLAZAR_POR_UN_SECRETO_ALEATORIO_LARGO
   ADMIN_EMAIL=tu-correo-de-admin
   ADMIN_PASSWORD=REEMPLAZAR_POR_UNA_CLAVE_LARGA
   COOKIE_SECURE=true
   ```

   Genera `SESSION_SECRET` en el VPS con `openssl rand -base64 48`. No guardes este archivo en el repo.
8. Instala `deploy/lexar.service` en `/etc/systemd/system/lexar.service`, recarga systemd y habilita el servicio. El servicio escucha en el puerto 3000 local y reinicia Node si se detiene.
9. Copia `deploy/nginx/lexar.conf.example` a la configuración activa de Nginx, reemplaza `TU_DOMINIO` por el dominio real y valida Nginx antes de recargarlo.
10. Cuando el DNS resuelva a la IPv4, emite el certificado con Certbot para el dominio raíz y `www`; verifica la renovación automática.
11. Prueba registro, inicio de sesión, ciclo, solicitud de recarga, aprobación en el panel y saldo. Activa backups y conserva una copia externa del JSON de producción.

El dominio y la IP definitivos son necesarios para completar los pasos de DNS y certificado.
