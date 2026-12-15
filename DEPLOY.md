# Desplegar Rueda

Next.js sirve la interfaz y `/api` en Vercel. Turso conserva los datos y las
notas; GitHub Actions ejecuta Python fuera de las funciones de Vercel. Usa
los planes gratuitos dentro de sus cuotas. No se necesita FastAPI ni un cron
de Vercel. Las credenciales no deben tener prefijo `NEXT_PUBLIC_`.

## 1. Turso e importación inicial

1. En [Turso](https://app.turso.tech/) crea una base libSQL vacía `rueda`
   en una región cercana a tu proyecto Vercel. Copia la URL `libsql://…`
   y crea un token de base de datos con lectura y escritura, no un token
   de administración de la cuenta. Usa la misma base en los tres entornos.
2. En el equipo que tiene `data/bolsa_santiago.db`, detén el ETL y haz una
   copia de respaldo. Abre PowerShell en la raíz con las dependencias del
   README instaladas. No guardes el token en el historial:

```powershell
$env:TURSO_DATABASE_URL = Read-Host "URL libsql de Turso"
$env:TURSO_AUTH_TOKEN = [System.Net.NetworkCredential]::new("", (Read-Host "Token de la base" -AsSecureString)).Password
try {
    .\.venv\Scripts\python.exe migrate_to_turso.py
    if ($LASTEXITCODE -ne 0) { throw "La migración no terminó" }
} finally {
    Remove-Item Env:TURSO_AUTH_TOKEN, Env:TURSO_DATABASE_URL
}
```

El script lee SQLite en modo solo lectura. Se puede repetir tras un corte:
no duplica claves ni reemplaza notas existentes en Turso. Publica al final.
No hay sincronización bidireccional. Si no tienes una base local, omite
la importación y ejecuta el workflow manual de la sección 2 antes del deploy.

En la consola SQL de Turso, comprueba la última publicación (30 acciones con
el catálogo inicial) y el número de notas sin consultar su contenido:

```sql
SELECT captured, count(*) AS acciones FROM metrics
WHERE captured = (SELECT max(captured) FROM published) GROUP BY captured;
SELECT count(*) AS notas FROM notes;
```

## 2. GitHub Actions

En `maxisantibanez/Rueda` abre **Settings → Secrets and variables → Actions
→ New repository secret**. Crea `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`.
No se necesita un PAT en Actions. Asegúrate de que Actions esté habilitado
y que `main` sea la rama predeterminada.

En **Actions → Rueda ETL → Run workflow** selecciona `main`. Deja
`refresh_dividends` en `false` para respetar la caché semanal o marca
`true` para renovarla. Revisa el resultado del job y repite la consulta
de `published`. El cron `30 21 * * 1-5` se programa de lunes a viernes a
las 21:30 UTC, incluidos festivos; GitHub puede retrasar su inicio.

## 3. Vercel

1. En GitHub, **Settings de tu cuenta → Developer settings → Personal
   access tokens → Fine-grained tokens → Generate new token**. Selecciona
   únicamente `maxisantibanez/Rueda` y concede **Actions: Read and write**.
   El token se usa desde Vercel para `workflow_dispatch` y su estado.
2. En Vercel, **Add New → Project**, importa `maxisantibanez/Rueda`.
   Selecciona **Next.js**, **Root Directory = `web`**, Node.js 24 y el
   comando de compilación `npm run build`. No hace falta otro servidor.
3. Configura estas cinco variables de servidor en **Production** antes
   de desplegar. Mantén habilitadas las variables de sistema de Vercel.

| Nombre | Valor |
| --- | --- |
| `TURSO_DATABASE_URL` | URL libSQL de la base `rueda` |
| `TURSO_AUTH_TOKEN` | Token de lectura y escritura de esa base |
| `GITHUB_REPO` | `maxisantibanez/Rueda` |
| `GITHUB_TOKEN` | Token de GitHub del paso 1, no el token automático de Actions |
| `RUEDA_ADMIN_PIN` | Clave larga, aleatoria y exclusiva; evita PIN cortos |

4. Pulsa **Deploy**. Vuelve a desplegar tras cambiar variables. No compartas
   los secretos de producción con previews de ramas no confiables.

## 4. Comprobación

Abre `/api/stocks` y `/accion/RIPLEY`. Sin PIN deben verse los datos
financieros pero no las notas privadas. Desbloquea las notas, guarda una
tesis y recarga. Prueba **Actualizar datos** y comprueba la ejecución en
Actions y `/api/etl/status`. Las escrituras requieren `x-rueda-pin` en
Vercel. El navegador guarda la clave en `sessionStorage` de esa pestaña.
El PIN es una protección básica, no una cuenta multiusuario; usa protección
de acceso al despliegue si necesitas restringir también la lectura pública.
