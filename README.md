# Amigo Secreto Familiar

Aplicación web para organizar el intercambio de regalos de la familia: registro con aprobación, ramas familiares,
relaciones y restricciones, sorteo automático en el servidor, carta secreta animada e invitaciones personales por WhatsApp.

- **Frontend:** Angular 22 (componentes standalone, signals, TypeScript 6), SCSS, interfaz en español.
- **Backend:** Supabase (PostgreSQL con RLS, Auth, Storage privado y Edge Functions en Deno). No hay backend NestJS.
- **Despliegue previsto:** Vercel (sitio estático) + Supabase (base de datos y funciones).

---

## 1. Estructura

```
src/app/              Aplicación Angular (páginas públicas, participante y administración)
src/app/core/         Servicios: autenticación, API de Supabase, validaciones, avisos
supabase/migrations/  Esquema, RLS, funciones SQL, sorteo atómico y datos de demostración (en orden)
supabase/functions/   Edge Functions: run-draw (sorteo) y reveal-assignment (carta secreta)
supabase/functions/_shared/draw-core.ts  Algoritmo de sorteo puro (probado sin red)
tests/unit/           Pruebas unitarias (algoritmo y validaciones)
tests/db/             Pruebas de base de datos con PGlite: ejecutan las migraciones reales
scripts/              gen-environment.mjs (genera environment.ts) y generate-demo-avatars.mjs
public/demo/avatars/  Avatares de demostración (SVG genéricos, no son personas reales)
```

## 2. Requisitos

- Node.js 22 o superior y npm 10 o superior.
- Un proyecto de Supabase (gratuito) y, opcionalmente, la CLI de Supabase para aplicar migraciones desde terminal.
- Una cuenta de Vercel para publicar (opcional para uso local).

## 3. Desarrollo local

```bash
npm install
cp .env.example .env        # en Windows: copy .env.example .env
# edita .env con SUPABASE_URL y SUPABASE_ANON_KEY (clave ANON / publishable)
npm run env                 # genera src/environments/environment.ts desde .env
npm start                   # http://localhost:4200
```

Si no defines las variables, la app abre con un aviso de configuración y no conecta con ningún proyecto.
**Nunca** pongas la clave `service_role` (o cualquier clave `sb_secret_`) en `.env`, en el frontend ni en Vercel.
El script `gen-environment.mjs` se niega a generar el archivo si detecta una clave secreta.

## 4. Configurar Supabase

### 4.1 Crear el proyecto y aplicar el esquema

Opción A, desde el editor SQL del panel de Supabase: ejecuta los cuatro archivos de `supabase/migrations/` **en orden**:

1. `20261210000001_esquema.sql`: tablas, tipos, restricciones y disparadores de bloqueo.
2. `20261210000002_seguridad_rls.sql`: RLS, permisos y bucket privado `participant-photos`.
3. `20261210000003_funciones.sql`: funciones de registro, invitaciones, sorteo (`commit_draw`) y carta (`reveal_my_assignment`).
4. `20261210000004_datos_demo.sql`: funciones `demo_load()` y `demo_purge()`.

Opción B, con la CLI: `supabase link --project-ref <ref>` y después `supabase db push`.

### 4.2 Autenticación

- En **Authentication → Providers → Email**, deja activada la **confirmación de correo**. Es obligatoria: el vínculo de un participante con la lista del administrador depende de que el correo esté confirmado.
- En **Authentication → URL Configuration**, pon como *Site URL* tu dominio de Vercel y añade a *Redirect URLs* `https://TU-DOMINIO/ingresar` y `https://TU-DOMINIO/**`.
- Para pruebas locales, `supabase/config.toml` ya trae `site_url = "http://localhost:4200"`.

### 4.3 Crear el primer administrador

1. Regístrate normalmente en la app y confirma tu correo.
2. En el editor SQL de Supabase ejecuta (el editor SQL no usa tu sesión, así que puede cambiar el rol):

```sql
update public.profiles set role = 'admin' where email = 'tu-correo@ejemplo.com';
```

Un nuevo usuario siempre entra con rol `participant`; el único camino a `admin` es esta actualización manual.

### 4.4 Desplegar las Edge Functions

```bash
supabase functions deploy run-draw
supabase functions deploy reveal-assignment
supabase secrets set ALLOWED_ORIGIN=https://TU-DOMINIO
```

Las funciones leen `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY`, que Supabase inyecta
automáticamente. **No** copies la clave service_role en el frontend ni en `.env`.
`ALLOWED_ORIGIN` limita el CORS; si no lo defines, el valor por defecto es `*`.

## 5. Datos de demostración

Inicia sesión como administrador, abre **Panel** y pulsa **Cargar demostración**. Se crea el evento
«Navidad Familiar 2026 (DEMO)» con 7 ramas, 16 participantes ficticios (14 aprobados y 2 pendientes) y varias
relaciones y restricciones de ejemplo. Las fotos son SVG genéricos en `public/demo/avatars/`.

Para eliminarlos, pulsa **Eliminar demostración**. Solo se borran eventos y participantes marcados como demo.
Los datos reales no se tocan.

## 6. Publicar en Vercel

1. Importa el repositorio en Vercel. `vercel.json` ya define el comando de compilación (`npm run build`),
   la carpeta de salida (`dist/amigo-secreto-familiar/browser`) y las reglas para que las rutas de Angular funcionen al recargar.
2. En **Settings → Environment Variables** define `SUPABASE_URL` y `SUPABASE_ANON_KEY` (solo públicas).
   El script `npm run env` las lee durante la compilación.
3. Despliega y vuelve a revisar la URL de Site en Supabase (sección 4.2).

## 7. Flujo de uso

1. **Participante:** se registra, elige su rama y sube una foto (JPG, PNG o WEBP; el tamaño máximo lo fija el evento).
   Queda pendiente hasta que el administrador lo apruebe.
2. **Administrador:** abre el registro, aprueba participantes, crea relaciones y restricciones, y comparte
   invitaciones personales por WhatsApp a quienes no tienen cuenta.
3. **Sorteo:** el administrador ejecuta el sorteo desde su panel. La Edge Function `run-draw` calcula la asignación
   completa, la valida y la guarda con `commit_draw` en una sola transacción. Si no hay una combinación válida,
   no se guarda nada. Después del sorteo el evento queda bloqueado y no hay botón para repetirlo.
4. **Carta secreta:** cada participante abre su carta. La Edge Function `reveal-assignment` devuelve solo su propia
   asignación; la foto se entrega con un enlace firmado de 120 segundos.

## 8. Pruebas

```bash
npm test          # pruebas unitarias: algoritmo de sorteo y validaciones
npm run test:db   # pruebas de base de datos: ejecutan las migraciones reales sobre PGlite
npm run test:all  # ambas
npm run build     # compilación de producción de Angular
```

Qué cubren las pruebas de base de datos: roles y RLS, registro y reclamación de participantes, visibilidad
de datos, invitaciones (solo se guarda el hash), validación y guardado del sorteo, bloqueo tras el sorteo,
apertura de cartas, permisos del bucket de fotos y carga/limpieza de la demostración.

## 9. Seguridad: qué protege qué

- El sorteo solo corre en el servidor. El navegador nunca recibe el algoritmo ni las asignaciones completas;
  la respuesta de `run-draw` solo contiene conteos.
- `commit_draw` vuelve a validar todo (elegibilidad, restricciones, relaciones, repetidos y autoasignación)
  dentro de la transacción.
- Las invitaciones usan 32 bytes aleatorios, caducan a los 30 días y en la base solo se guarda su hash SHA-256.
- Las fotos están en un bucket privado. Cada participante solo sube dentro de su propia carpeta y las vistas usan URLs firmadas de corta duración.
- Las políticas RLS impiden que un participante lea asignaciones ajenas, resultados completos o registros de
  otros participantes. Solo el administrador ve la tabla completa de resultados.

## 10. Limitaciones conocidas

- **Verificación parcial.** Esta entrega se compiló con `ng build` y pasó las pruebas unitarias y de base de datos
  con PGlite. **No se probó contra un proyecto Supabase real**, ni se ejecutaron las Edge Functions en Deno,
  ni hay pruebas de navegador de extremo a extremo. Antes de usarla en producción, prueba el flujo completo en un proyecto de prueba.
- **Límite de foto por evento:** la validación del tamaño (1 a 10 MB) se hace en el navegador. El bucket aplica un límite global de 10 MB.
- **Sin recuperación de contraseña** en la interfaz; se usa el flujo estándar de Supabase desde su panel.
- **Sin limitación de intentos** en `invitation_info`. Conviene activar los límites de tasa de Supabase o un WAF.
- **Evento de demostración:** está en estado «abierto» pero no aparece en el registro público.
- **Sorteo con reintentos:** el algoritmo busca la combinación con más regalos entre ramas distintas; si no hay ninguna combinación válida, informa del problema y no guarda nada.
- **Confirmación de participación:** los participantes que el administrador crea sin cuenta se marcan como confirmados
  solo cuando el administrador lo indica (por ejemplo, tras confirmarlo por WhatsApp).
