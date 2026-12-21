-- ============================================================================
-- Certifications: editable evidence, admin credential checks, and consistent
-- approval when an application is approved.
--
-- Backfill: any pending certification attached to an already-approved
-- application is approved with that application (including Sutha's two
-- courses). Future approvals do the same; later provider edits return the
-- certification to pending until an admin checks it again.
-- ============================================================================

update public.credentials c
set review_status = 'approved',
    reviewed_at = coalesce(c.reviewed_at, a.reviewed_at, now())
from public.applications a
where a.id = c.application_id
  and a.status = 'approved'
  and c.review_status = 'pending';

create or replace function public.review_application(
  p_application_id uuid,
  p_decision public.application_status,
  p_reason text default ''
) returns public.applications
language plpgsql security definer set search_path = public, extensions as $$
declare
  a public.applications;
begin
  if not public.is_admin() then
    raise exception 'Only a Glamoora admin can review applications.';
  end if;
  select * into a from public.applications where id = p_application_id;
  if not found then raise exception 'Application not found'; end if;

  if not (p_decision = any (case a.status
    when 'submitted'    then array['under_review','approved','changes_requested','rejected']::public.application_status[]
    when 'under_review' then array['approved','changes_requested','rejected']::public.application_status[]
    else array[]::public.application_status[] end)) then
    raise exception 'Cannot move a % application to %.', replace(a.status::text, '_', ' '), replace(p_decision::text, '_', ' ');
  end if;

  update public.applications
    set status = p_decision,
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        decision_reason = case when p_decision = 'approved' then ''
                               else coalesce(nullif(trim(p_reason), ''), 'No reason recorded') end,
        updated_at = now()
    where id = a.id returning * into a;

  if p_decision = 'approved' then
    update public.profiles set verification = 'verified' where id = a.provider_id;
    update public.credentials
      set review_status = 'approved',
          reviewed_at = coalesce(reviewed_at, now())
      where application_id = a.id and review_status = 'pending';
    perform public.notify(a.provider_id, 'verification', 'You are verified',
      'Your application was approved - the verified badge is live on your profile.');
  elsif p_decision = 'changes_requested' then
    perform public.notify(a.provider_id, 'verification', 'Changes requested', a.decision_reason);
  elsif p_decision = 'rejected' then
    perform public.notify(a.provider_id, 'verification', 'Application not approved', a.decision_reason);
  else
    perform public.notify(a.provider_id, 'verification', 'Application under review',
      'A Glamoora admin is reviewing your application.');
  end if;
  perform public.record_event('application_reviewed', auth.uid()::text, a.provider_id, null,
    jsonb_build_object('decision', p_decision, 'applicationId', a.id));
  return a;
end $$;

create or replace function public.save_credential(
  p_application_id uuid,
  p_type text,
  p_issuing_authority text default '',
  p_reference_number text default '',
  p_expires_at date default null,
  p_files text[] default '{}'
) returns public.credentials
language plpgsql security definer set search_path = public, extensions as $$
declare
  ap public.applications;
  v_row public.credentials;
  v_files text[];
  v_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into ap from public.applications where id = p_application_id;
  if not found then raise exception 'Start your application first.'; end if;
  if ap.provider_id <> auth.uid() then
    raise exception 'Only the studio owner can attach evidence.';
  end if;
  if coalesce(trim(p_type), '') = '' then
    raise exception 'Choose the document type.';
  end if;
  v_files := array(select btrim(x) from unnest(coalesce(p_files, '{}')) x where btrim(x) <> '');
  if coalesce(array_length(v_files, 1), 0) = 0 then
    raise exception 'Upload at least one document scan.';
  end if;
  if array_length(v_files, 1) > 4 then
    raise exception 'Attach up to 4 scans per certification.';
  end if;

  insert into public.credentials
    (application_id, type, issuing_authority, reference_number, expires_at, files)
  values
    (p_application_id, trim(p_type), trim(coalesce(p_issuing_authority, '')),
     trim(coalesce(p_reference_number, '')), p_expires_at, v_files)
  returning * into v_row;

  if ap.status = 'approved' then
    select display_name into v_name from public.profiles where id = ap.provider_id;
    perform public.notify(adm.id, 'verification_request', 'Certification added for check',
      coalesce(v_name, 'A studio') || ' added "' || v_row.type || '" for review.')
    from public.profiles adm where adm.role = 'admin';
  end if;
  return v_row;
end $$;

create or replace function public.update_credential(
  p_credential_id uuid,
  p_type text,
  p_issuing_authority text default '',
  p_reference_number text default '',
  p_expires_at date default null,
  p_files text[] default '{}'
) returns public.credentials
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_row public.credentials;
  ap public.applications;
  v_files text[];
  v_name text;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into v_row from public.credentials where id = p_credential_id for update;
  if not found then raise exception 'Certification not found.'; end if;
  select * into ap from public.applications where id = v_row.application_id;
  if not found or ap.provider_id <> auth.uid() then
    raise exception 'Only the studio owner can update evidence.';
  end if;
  if coalesce(trim(p_type), '') = '' then
    raise exception 'Choose the document type.';
  end if;
  v_files := array(select btrim(x) from unnest(coalesce(p_files, '{}')) x where btrim(x) <> '');
  if coalesce(array_length(v_files, 1), 0) = 0 then
    raise exception 'Upload at least one document scan.';
  end if;
  if array_length(v_files, 1) > 4 then
    raise exception 'Attach up to 4 scans per certification.';
  end if;

  if v_row.type = trim(p_type)
     and v_row.issuing_authority = trim(coalesce(p_issuing_authority, ''))
     and v_row.reference_number = trim(coalesce(p_reference_number, ''))
     and v_row.expires_at is not distinct from p_expires_at
     and v_row.files = v_files then
    return v_row;
  end if;

  update public.credentials
    set type = trim(p_type),
        issuing_authority = trim(coalesce(p_issuing_authority, '')),
        reference_number = trim(coalesce(p_reference_number, '')),
        expires_at = p_expires_at,
        files = v_files,
        review_status = 'pending',
        reviewed_at = null
    where id = v_row.id
    returning * into v_row;

  if ap.status = 'approved' then
    select display_name into v_name from public.profiles where id = ap.provider_id;
    perform public.notify(adm.id, 'verification_request', 'Certification updated for check',
      coalesce(v_name, 'A studio') || ' updated "' || v_row.type || '" for review.')
    from public.profiles adm where adm.role = 'admin';
  end if;
  perform public.record_event('credential_updated', auth.uid()::text, ap.provider_id, null,
    jsonb_build_object('credentialId', v_row.id, 'applicationId', ap.id));
  return v_row;
end $$;

create or replace function public.review_credential(
  p_credential_id uuid,
  p_decision public.credential_status
) returns public.credentials
language plpgsql security definer set search_path = public, extensions as $$
declare
  c public.credentials;
  ap public.applications;
begin
  if not public.is_admin() then
    raise exception 'Only a Glamoora admin can check certifications.';
  end if;
  if p_decision is null or p_decision = 'pending' then
    raise exception 'Choose approved or rejected.';
  end if;
  select * into c from public.credentials where id = p_credential_id for update;
  if not found then raise exception 'Certification not found.'; end if;
  select * into ap from public.applications where id = c.application_id;

  update public.credentials
    set review_status = p_decision,
        reviewed_at = now()
    where id = c.id
    returning * into c;

  if ap.id is not null then
    if p_decision = 'approved' then
      perform public.notify(ap.provider_id, 'verification', 'Certification checked',
        'Your certification "' || c.type || '" was checked and approved.');
    else
      perform public.notify(ap.provider_id, 'verification', 'Certification not approved',
        'Your certification "' || c.type || '" was not approved. Update it in Studio.');
    end if;
    perform public.record_event('credential_reviewed', auth.uid()::text, ap.provider_id, null,
      jsonb_build_object('credentialId', c.id, 'decision', p_decision, 'applicationId', ap.id));
  end if;
  return c;
end $$;

revoke execute on function public.review_application(uuid, public.application_status, text) from public, anon;
revoke execute on function public.save_credential(uuid, text, text, text, date, text[]) from public, anon;
revoke execute on function public.update_credential(uuid, text, text, text, date, text[]) from public, anon;
revoke execute on function public.review_credential(uuid, public.credential_status) from public, anon;
grant execute on function public.review_application(uuid, public.application_status, text) to authenticated, service_role;
grant execute on function public.save_credential(uuid, text, text, text, date, text[]) to authenticated, service_role;
grant execute on function public.update_credential(uuid, text, text, text, date, text[]) to authenticated, service_role;
grant execute on function public.review_credential(uuid, public.credential_status) to authenticated, service_role;
