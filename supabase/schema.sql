-- Monse's Nail Studio — ejecutar completo en Supabase > SQL Editor
create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  phone text,
  password_hash text not null,
  role text not null default 'client' check (role in ('admin','client')),
  created_at timestamptz not null default now()
);

create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  name text not null,
  description text,
  price numeric(10,2) not null default 0,
  duration_min int not null default 60,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists promos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  discount_type text not null default 'percent' check (discount_type in ('percent','amount')),
  discount_value numeric(10,2) not null default 0,
  service_id uuid references services(id) on delete set null, -- null = aplica a toda la cita
  starts_on date,
  ends_on date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references users(id) on delete cascade,
  items jsonb not null default '[]',          -- [{id,name,price,duration_min}]
  promo_id uuid references promos(id) on delete set null,
  promo_title text,
  date date not null,
  time text not null,                          -- 'HH:MM'
  duration_min int not null default 60,
  subtotal numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  status text not null default 'pendiente' check (status in ('pendiente','confirmada','completada','cancelada')),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists appointments_date_idx on appointments(date);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references appointments(id) on delete cascade,
  amount numeric(10,2) not null,
  method text not null default 'transferencia' check (method in ('transferencia','efectivo','tarjeta')),
  reference text,
  proof_path text,
  status text not null default 'pendiente' check (status in ('pendiente','verificado','rechazado')),
  paid_on date not null default current_date,
  verified_on date,
  verified_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index if not exists payments_verified_idx on payments(verified_on) where status = 'verificado';

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  appointment_id uuid not null unique references appointments(id) on delete cascade,
  client_id uuid references users(id),
  client_name text,
  items jsonb not null default '[]',
  subtotal numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  total numeric(10,2) not null default 0,
  status text not null default 'emitida' check (status in ('emitida','anulada')),
  issued_on date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists settings (key text primary key, value jsonb not null);

-- Seguridad: solo el servidor (service_role) accede a los datos; el navegador nunca toca la BD.
alter table users enable row level security;
alter table services enable row level security;
alter table promos enable row level security;
alter table appointments enable row level security;
alter table payments enable row level security;
alter table invoices enable row level security;
alter table settings enable row level security;

-- Datos iniciales
insert into settings(key,value) values
 ('business', '{"name":"Monse''s Nail Studio","phone":"","address":"","instagram":""}'),
 ('bank',     '{"bank":"Banco Atlántida","account":"0000-0000-0000","holder":"Monse","type":"Ahorro","note":"Envía tu comprobante después de transferir."}'),
 ('hours',    '{"open":"09:00","close":"18:00","slot":30,"closed_days":[0]}')
on conflict (key) do nothing;

insert into services (category,name,description,price,duration_min,sort)
select * from (values
 ('Uñas acrílicas','Uñas acrílicas','Set completo de uñas acrílicas en la forma y largo que prefieras.',650,150,1),
 ('Uñas acrílicas','Pintado permanente','Esmalte semipermanente de larga duración.',300,60,2),
 ('Uñas acrílicas','Builder gel con pintado permanente','Refuerzo en builder gel + color permanente.',550,120,3),
 ('Uñas acrílicas','Baño acrílico','Capa de acrílico sobre tu uña natural para darle fuerza.',500,90,4),
 ('Uñas acrílicas','Nivelación con builder gel en uña natural','Superficie lisa y pareja sobre uña natural.',450,90,5),
 ('Uñas acrílicas','Nivelación con rubber','Base rubber que nivela y flexibiliza la uña.',450,90,6),
 ('Uñas acrílicas','Dual System','Uñas esculpidas con sistema dual y acabado perfecto.',700,150,7),
 ('Uñas acrílicas','Acripie','Uñas acrílicas para los pies.',600,120,8),
 ('Uñas acrílicas','Retiro acrílico','Retiro seguro de acrílico sin dañar tu uña.',150,45,9),
 ('Uñas acrílicas','Refill','Relleno de acrílico a las 2–3 semanas.',450,90,10),
 ('Uñas acrílicas','Retiro de permanente','Retiro de esmalte permanente.',100,30,11),
 ('Pedicura','Pedicura spa con pintado permanente','Exfoliación, mascarilla, masaje e hidratación + color permanente.',550,90,12),
 ('Pedicura','Pedicura normal con pintado permanente','Limpieza, corte y limado + color permanente.',400,75,13),
 ('Pedicura','Pedicura estética con pintado permanente','Pedicura detallada con acabado estético + color permanente.',450,80,14),
 ('Pedicura','Pedicura clínica (no incluye pintado)','Tratamiento para callosidades y uñas con cuidado especial.',500,75,15),
 ('Otros servicios','Pintado permanente con vitamina','Color permanente con tratamiento de vitaminas para tus uñas.',350,60,16)
) as v(category,name,description,price,duration_min,sort)
where not exists (select 1 from services);

insert into promos (title,description,discount_type,discount_value)
select 'Promo de bienvenida 10%','10% de descuento en tu primera cita','percent',10
where not exists (select 1 from promos);
-- Horarios por día: la admin abre/cierra días y bloquea horas puntuales
create table if not exists day_overrides (
  date date primary key,
  closed boolean not null default false,
  open text,
  close text,
  blocked jsonb not null default '[]'
);
alter table day_overrides enable row level security;
notify pgrst, 'reload schema';

-- Galería "Nuestro trabajo": fotos de diseños que la admin publica
create table if not exists gallery (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  image_path text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table gallery enable row level security;
notify pgrst, 'reload schema';
