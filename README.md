# Monse's Nail Studio

Sistema de citas, pagos por transferencia, facturación y reportes. Node + Supabase (proyecto `lgxjjfvfubqfqzfcatqd`).

## Puesta en marcha
1. Supabase → **SQL Editor** → pega y ejecuta [supabase/schema.sql](supabase/schema.sql) (tablas, servicios y precios iniciales).
2. Supabase → **Project Settings → API Keys** → copia la **service_role** y pégala en `.env` (`SUPABASE_SERVICE_KEY`).
3. Ajusta `ADMIN_EMAIL` / `ADMIN_PASSWORD` en `.env` (la admin se crea sola al primer arranque).
4. `npm install` y `npm start` → http://localhost:3000

El navegador nunca habla con Supabase: todo pasa por el servidor, y las tablas tienen RLS activado.
