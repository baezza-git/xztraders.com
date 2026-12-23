-- Cuentas de socio de XZ TRADERS (src/cuentas.js).
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede ejecutar más de una vez.
--
-- Solo la API de Netlify lee y escribe aquí, con la clave de servicio
-- (SUPABASE_SERVICE_KEY). RLS activado y sin políticas: con la clave pública
-- (anon) no se puede leer nada.

create extension if not exists pgcrypto;

create table if not exists public.socios (
  id           uuid primary key default gen_random_uuid(),
  email        text not null unique check (email = lower(email)),
  pass_hash    text not null,                         -- scrypt, nunca la contraseña
  exchange     text not null check (exchange in ('lbank', 'bingx')),
  uid          text not null,                         -- UID de LBANK o BingX
  verified     boolean not null default false,        -- email confirmado
  verify_hash  text,                                  -- SHA-256 del enlace de confirmación
  verify_exp   timestamptz,
  reset_hash   text,                                  -- SHA-256 del enlace para cambiar la contraseña
  reset_exp    timestamptz,
  mail_at      timestamptz,                           -- último email enviado (uno por minuto como mucho)
  created_at   timestamptz not null default now(),
  verified_at  timestamptz,
  last_login   timestamptz
);

-- Un UID, una sola cuenta confirmada.
create unique index if not exists socios_uid_verificado on public.socios (exchange, uid) where verified;
create index if not exists socios_verify_hash on public.socios (verify_hash) where verify_hash is not null;
create index if not exists socios_reset_hash on public.socios (reset_hash) where reset_hash is not null;

alter table public.socios enable row level security;
revoke all on public.socios from anon, authenticated;
-- Los proyectos nuevos no dan permisos a service_role en las tablas nuevas.
grant select, insert, update on public.socios to service_role;

-- Cuenta master (la del dueño): todo desbloqueado y sin los enlaces privados,
-- para enseñar la pantalla. Se marca a mano en Supabase:
--   update public.socios set master = true where email = '...';
alter table public.socios add column if not exists master boolean not null default false;

-- Emails automáticos según la fase del socio (src/correos.js).
alter table public.socios add column if not exists mail_optout     boolean not null default false; -- se dio de baja
alter table public.socios add column if not exists mail_stage      text;        -- uid, deposito, operar, activo o inactivo
alter table public.socios add column if not exists mail_stage_at   timestamptz; -- desde cuándo está en esa fase
alter table public.socios add column if not exists mail_step       integer not null default 0; -- emails de la fase ya enviados
alter table public.socios add column if not exists mail_last_at    timestamptz; -- último email automático
alter table public.socios add column if not exists mail_checked_at timestamptz; -- última revisión con el exchange
create index if not exists socios_mail_checked on public.socios (mail_checked_at nulls first) where verified and not master and not mail_optout;
