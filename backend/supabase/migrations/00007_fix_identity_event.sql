-- Fix save_identity_doc: record_event needs the booking_id argument before meta.
-- The old call passed jsonb_build_object(...) as p_booking (uuid), so uploading
-- an IC failed with "function public.record_event(...) does not exist".

create or replace function public.save_identity_doc(
  p_type public.id_doc_type,
  p_front text,
  p_back text default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_provider public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into v_provider from public.profiles where id = auth.uid();
  if not found or v_provider.role <> 'provider' then
    raise exception 'Only the studio owner can submit identity documents.';
  end if;
  if v_provider.verification = 'suspended' then
    raise exception 'Suspended studios must contact support.';
  end if;
  if v_provider.verification = 'verified' then
    raise exception 'Your identity was already verified.';
  end if;
  if p_front is null or length(p_front) = 0 or length(p_front) > 600000 then
    raise exception 'Upload a smaller image of the document front.';
  end if;
  if p_type = 'passport' and coalesce(p_back, '') !~ '^\s*$' then
    raise exception 'Passport upload is one page only — do not add a back image.';
  end if;
  if p_type = 'ic' and (p_back is null or length(p_back) = 0 or length(p_back) > 600000) then
    raise exception 'Upload both IC sides (front and back).';
  end if;

  insert into public.id_docs (provider_id, type, front, back, submitted_at)
  values (auth.uid(), p_type, p_front, case p_type when 'ic' then p_back else null end, now())
  on conflict (provider_id) do update
    set type = excluded.type, front = excluded.front,
        back = excluded.back, submitted_at = excluded.submitted_at;

  perform public.record_event('id_doc_saved', auth.uid()::text, auth.uid(), null,
    jsonb_build_object('docType', p_type));
end $$;
