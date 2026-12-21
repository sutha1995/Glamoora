-- ============================================================================
-- Fix review_application: cast transition arrays to application_status[].
--
-- PostgreSQL inferred `array['under_review', ...]` as text[], so the CASE
-- expression failed with "CASE/WHEN could not convert type text[] to
-- application_status[]" and no admin could approve, request changes or reject
-- an application.
-- ============================================================================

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

revoke execute on function public.review_application(uuid, public.application_status, text) from public, anon;
grant execute on function public.review_application(uuid, public.application_status, text) to authenticated, service_role;
