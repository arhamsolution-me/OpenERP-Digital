do $$
declare n int;result jsonb; p integer; rate numeric;
begin
 select price into p from public.modules where id='menu';
 for n in 1..36 loop
 rate:=case when n>=36 then .55 when n>=24 then .60 when n>=12 then .65 when n>=6 then .70 when n>=3 then .75 else .8 end;
 result:=erp_private.reprice(null,array['menu'],'business','month',n,round(p*n*rate)::int);
 result:=erp_private.reprice(null,array['menu'],'personal','month',n,round(p*n*rate*.9)::int);
 if n%12=0 then result:=erp_private.reprice(null,array['menu'],'business','year',n/12,round(p*n*rate)::int);end if;
 end loop;
end $$;
