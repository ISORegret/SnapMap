-- Spot photos move out of the spots.images JSON column (base64 data URLs)
-- into Storage, matching post-images / event-images / avatars.
-- Run this BEFORE deploying the Phase 1 client: the client uploads new and
-- edited spot photos to this bucket and refuses to store new base64.
-- Existing rows keep working untouched — the client reads legacy data URLs
-- and migrates a spot's photos to Storage the next time that spot is saved.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('spot-images', 'spot-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = true,
    file_size_limit = 5242880,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Spot images are publicly readable" on storage.objects;
create policy "Spot images are publicly readable"
  on storage.objects for select
  to public
  using (bucket_id = 'spot-images');

drop policy if exists "Active users can upload spot photos" on storage.objects;
create policy "Active users can upload spot photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'spot-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_account_active()
  );

drop policy if exists "Spot photo uploaders can remove files" on storage.objects;
create policy "Spot photo uploaders can remove files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'spot-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_app_admin())
  );
