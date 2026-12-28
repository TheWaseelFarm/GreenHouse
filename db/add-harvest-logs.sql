-- ============================================================================
-- Al-Waseel Farm — Inventory / Harvest Log (المخزون).
-- Two kinds of row, both entered by Mohammed:
--   • entry_type='harvest' (وارد) — each line's harvest weighed after picking,
--     with the variety, rejected weight, an optional 10-berry sample, photos.
--   • entry_type='out' (خارج) — fruit leaving stock, with its destination:
--     grove (sold via Grove), direct (sold directly), personal (home / gifts,
--     free), waste (spoiled). Stock on hand = harvested sellable − out. The dashboard accumulates these into
-- production KPIs (kg per plant, waste %, season projection, profit).
-- Run ONCE in Supabase -> SQL Editor. Safe to re-run.
-- Photos go to the existing public `plant-photos` bucket under harvest/.
-- ============================================================================

create table if not exists harvest_logs (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  harvest_date  date        not null default current_date,
  line          smallint,                         -- greenhouse line 1..6
  variety       text        not null,             -- 'albion' | 'festival'
  entry_type    text        not null default 'harvest', -- 'harvest' | 'out' | 'count' (fridge stock count)
  destination   text,                             -- out only: grove|direct|personal|waste
  punnets       integer,                          -- out only: punnets dispatched (optional)
  gross_kg      numeric     not null,             -- harvest: total picked; out: weight leaving
  rejected_kg   numeric     not null default 0,   -- graded-out weight
  sample_g      numeric,                          -- weight of a 10-berry sample (g)
  note          text,
  photo_urls    jsonb       not null default '[]'::jsonb,
  author        text
);

create index if not exists harvest_logs_date_idx    on harvest_logs (harvest_date desc);
create index if not exists harvest_logs_variety_idx on harvest_logs (variety);
create index if not exists harvest_logs_type_idx    on harvest_logs (entry_type);

-- RLS on with no public policies: only the server-side service key reads/writes.
alter table harvest_logs enable row level security;
