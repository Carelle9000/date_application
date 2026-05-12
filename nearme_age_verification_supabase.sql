-- NearMe Supabase profile fields for Stripe Identity age verification
alter table profiles
add column if not exists country_of_residence text,
add column if not exists document_country text,
add column if not exists document_type text,
add column if not exists age_verified boolean default false,
add column if not exists age_over_18 boolean default false,
add column if not exists verification_status text default 'not_started',
add column if not exists stripe_verification_session_id text,
add column if not exists age_verified_at timestamptz;

-- Example safety check. Adapt this to your exact table names and RLS model.
create policy "Only verified adults can read dating profiles"
on profiles
for select
using (
  auth.uid() = id
  or exists (
    select 1 from profiles me
    where me.id = auth.uid()
      and me.age_verified = true
      and me.age_over_18 = true
      and me.verification_status = 'approved'
  )
);
