-- Medición temporal (src/frescura.js, hasta el 28-12-2026): lo que devuelven
-- LBANK y BingX de unos pocos socios cada 2 minutos. Socios anónimos (u).
-- Ya aplicada en el proyecto. Al terminar: drop table public.frescura;
create table if not exists public.frescura (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  exchange text not null check (exchange in ('lbank', 'bingx', 'meta')),
  u text not null,
  datos jsonb not null
);
create index if not exists frescura_ex_u_at on public.frescura (exchange, u, at);
alter table public.frescura enable row level security;
-- Sin políticas: solo la clave de servicio (las funciones de Netlify) la usa.
revoke all on public.frescura from anon, authenticated;
grant select, insert on public.frescura to service_role;
