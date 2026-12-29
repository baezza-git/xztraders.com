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
alter table public.socios add column if not exists mail_stage_prev text;        -- fase anterior (para el informe diario)
alter table public.socios add column if not exists mail_changed_at timestamptz; -- cuándo cambió de fase

-- Contadores diarios para el informe (src/estadisticas.js): visitas, registros,
-- emails enviados, errores… por día de Madrid. Solo números.
create table if not exists public.estadisticas (
  dia   date   not null,
  clave text   not null,
  valor bigint not null default 0,
  primary key (dia, clave)
);
alter table public.estadisticas enable row level security;
revoke all on public.estadisticas from anon, authenticated;
grant select, insert, update on public.estadisticas to service_role;

-- Suma de golpe varios contadores de un día (atómico: sin perder visitas).
create or replace function public.sumar_estadisticas(p_dia date, p_valores jsonb)
returns void language sql security invoker set search_path = '' as $$
  insert into public.estadisticas (dia, clave, valor)
  select p_dia, key, value::bigint from jsonb_each_text(p_valores)
  on conflict (dia, clave) do update set valor = public.estadisticas.valor + excluded.valor;
$$;
revoke execute on function public.sumar_estadisticas(date, jsonb) from public, anon, authenticated;
grant execute on function public.sumar_estadisticas(date, jsonb) to service_role;

-- Cashback: el socio lo solicita en /socios/cashback/ y el dueño lo aprueba a
-- mano en /socios/admin/ (src/handler.js). Llega en el Excel del informe diario.
alter table public.socios add column if not exists cb_estado text check (cb_estado in ('pendiente', 'aprobado', 'rechazado'));
alter table public.socios add column if not exists cb_solicitado_at timestamptz; -- cuándo lo pidió
alter table public.socios add column if not exists cb_revisado_at   timestamptz; -- cuándo se aprobó o rechazó
alter table public.socios add column if not exists cb_desde         timestamptz; -- desde qué día de LBANK cuenta (aprobado)
alter table public.socios add column if not exists cb_datos         jsonb;       -- depósito y volumen de su última visita
create index if not exists socios_cb_estado on public.socios (cb_solicitado_at) where cb_estado is not null;

-- Perfil (/socios/perfil/, src/perfil.js): alias que elige el socio y cuándo
-- subió la foto (la foto está en Netlify Blobs, store socios-fotos).
alter table public.socios add column if not exists alias text check (alias is null or char_length(alias) between 2 and 20);
-- El alias no se repite entre socios (sin distinguir mayúsculas): sale en el Ranking.
create unique index if not exists socios_alias_unico on public.socios (lower(alias)) where alias is not null;
alter table public.socios add column if not exists foto_at timestamptz;
-- Usuario de Telegram (opcional, «@nombre»): solo lo ven el socio y el dueño
-- (administración), para poder escribirle. Nunca sale en el Ranking.
alter table public.socios add column if not exists telegram text check (telegram is null or telegram ~ '^@[A-Za-z][A-Za-z0-9_]{4,31}$');

-- Registros (src/log.js): errores, avisos, emails enviados o fallidos, errores
-- de JavaScript de la web y la vigilancia de cada hora. Sin emails ni datos
-- personales (los limpia log.js). Se borran a los 30 días (vigilancia-cron).
create table if not exists public.registros (
  id     bigint generated always as identity primary key,
  ts     timestamptz not null default now(),
  nivel  text not null check (nivel in ('info', 'aviso', 'error')),
  evento text not null check (char_length(evento) <= 60),
  datos  jsonb not null default '{}'::jsonb
);
create index if not exists registros_ts on public.registros (ts desc);
create index if not exists registros_nivel on public.registros (nivel, ts desc) where nivel <> 'info';
alter table public.registros enable row level security;
revoke all on public.registros from anon, authenticated;
grant select, insert, delete on public.registros to service_role;
