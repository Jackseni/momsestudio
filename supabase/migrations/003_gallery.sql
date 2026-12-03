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
