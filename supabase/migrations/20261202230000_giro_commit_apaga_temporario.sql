-- giro_commit: ao concluir um envio em partes, APAGA a linha temporária (<nome>#tmp-...) em vez de marcá-la como
-- removida. Antes, cada cópia do banco da Loja (a cada poucos minutos) deixava uma linha morta em giro_private.files
-- (13.823 limpas em 08/11/2026; 280 de novo em 02/12/2026). O resto da função é idêntico.
create or replace function public.giro_commit(p_token text, p_bucket text, p_tmp text, p_name text, p_parts integer, p_type text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare t record;
begin
  perform giro_private.check_token(p_token);
  select data, parts into t from giro_private.files where bucket = p_bucket and name = p_tmp for update;
  if t is null or t.parts <> p_parts then raise exception 'envio incompleto'; end if;
  insert into giro_private.files (bucket, name, data, parts, content_type, size, removido, updated_at)
  values (p_bucket, p_name, t.data, p_parts, p_type, length(t.data), false, now())
  on conflict (bucket, name) do update set data = excluded.data, parts = excluded.parts, content_type = excluded.content_type,
    size = excluded.size, removido = false, updated_at = now();
  delete from giro_private.files where bucket = p_bucket and name = p_tmp;
end $function$;
