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
