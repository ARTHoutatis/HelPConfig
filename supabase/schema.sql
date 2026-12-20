-- Schéma Supabase minimal pour HelPConfig (plan comparateur gratuit).
-- À exécuter dans Supabase : SQL Editor > New query > coller > Run.
-- La clé service_role (GitHub Actions) contourne RLS ; ne jamais l'exposer côté site.

create table if not exists products (
  id text primary key,             -- ex. gpu-rtx-5070-...
  category text not null,
  name text not null,
  brand text,
  gtin text,
  mpn text,
  attrs jsonb default '{}'::jsonb, -- socket, vramGo, tdp, longueur, etc.
  image text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create unique index if not exists products_gtin_uidx on products (gtin) where gtin is not null and gtin <> '';

create table if not exists offers (
  id bigint generated always as identity primary key,
  product_id text references products(id) on delete cascade,
  merchant text not null,
  seller text,
  seller_type text not null default 'direct',   -- direct | marketplace
  url text not null,
  price numeric(10,2) not null check (price > 0),
  shipping numeric(10,2) check (shipping is null or shipping >= 0),
  shipping_estimated boolean default false,
  currency text default 'EUR',
  stock boolean not null default true,
  condition text default 'new',
  source_method text,                            -- json-ld | internal-api | feed | html | rss | llm | user
  captured_at timestamptz not null default now(),
  unique (product_id, merchant, seller)
);

create table if not exists price_history (
  product_id text references products(id) on delete cascade,
  merchant text not null,
  total numeric(10,2) not null,
  price numeric(10,2) not null,
  shipping numeric(10,2),
  captured_at timestamptz not null default now(),
  primary key (product_id, merchant, captured_at)
);
create index if not exists price_history_recent on price_history (product_id, captured_at desc);

create table if not exists merchants (
  name text primary key,
  active boolean default true,
  last_ok timestamptz,
  last_try timestamptz,
  paused_reason text,
  methods text[] default '{}'
);

create table if not exists runs (
  id bigint generated always as identity primary key,
  started_at timestamptz default now(),
  finished_at timestamptz,
  merchants int,
  offers_seen int,
  errors int,
  note text
);

create table if not exists reports (               -- signalements utilisateurs (plus tard)
  id bigint generated always as identity primary key,
  offer_url text not null,
  reported_price numeric(10,2),
  seen_at date,
  message text,
  created_at timestamptz default now(),
  status text default 'new'
);

-- Sécurité ligne par ligne : aucune lecture publique directe des tables internes.
-- Le site utilise l'export JSON statique ; service_role reste côté GitHub Actions.
alter table products enable row level security;
alter table offers enable row level security;
alter table price_history enable row level security;
alter table merchants enable row level security;
alter table runs enable row level security;
alter table reports enable row level security;

-- Amorçage léger pour le keep-alive (facultatif) :
insert into merchants (name, active, methods)
values
  ('eBay.fr', true, array['ebay-api']),
  ('Infomax', true, array['json-ld']),
  ('Caseking', true, array['json-ld']),
  ('Alternate', true, array['json-ld'])
on conflict (name) do nothing;
