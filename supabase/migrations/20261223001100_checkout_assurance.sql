create function public.checkout_verified() returns boolean
language sql stable set search_path='' as $$
  select (select auth.jwt())->>'aal' = 'aal2';
$$;
revoke all on function public.checkout_verified() from public, anon;
grant execute on function public.checkout_verified() to authenticated;
notify pgrst, 'reload schema';
