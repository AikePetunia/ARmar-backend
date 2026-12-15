-- Contadores de filtros (facetas) para GET /products.
-- Pegar en Supabase -> SQL Editor y ejecutar una vez. Mientras no exista, la API responde facets: null.
--
-- Usa los mismos filtros que la busqueda. En cada grupo (la clave antes de ":") se cuenta
-- sin aplicar la seleccion de ese mismo grupo, asi el front puede ofrecer las otras opciones.

create index if not exists products_tags_idx on products using gin (product_tags);

create or replace function product_facets(
	p_tokens text[] default '{}',
	p_capacities text[] default '{}',
	p_tags text[] default '{}',
	p_roles text[] default '{}',
	p_store_id text default null,
	p_min_price real default null,
	p_max_price real default null,
	p_max_missing int default 999,
	p_since date default null
) returns jsonb
language sql stable
as $$
	with selected as (
		select split_part(t, ':', 1) as key, array_agg(t) as tags
		from unnest(p_tags) as t
		group by 1
	),
	-- si hay filtros por tag, solo interesan los productos que cumplen todos los grupos menos uno
	matches as materialized (
		select
			p.product_tags,
			-- grupos seleccionados que este producto no cumple
			case when cardinality(p_tags) = 0 then '{}'::text[]
				else array(select s.key from selected s where not (p.product_tags && s.tags))
			end as missed
		from products p
		join stores st on st.store_id = p.store_id
		where p.missing < p_max_missing
			and (p_since is null or p.last_scraped_at >= p_since)
			and (p_store_id is null or p.store_id = p_store_id)
			and (p_min_price is null or p.last_price >= p_min_price)
			and (p_max_price is null or p.last_price <= p_max_price)
			and (cardinality(p_roles) = 0 or st.store_role && p_roles)
			and not exists (select 1 from unnest(p_tokens) w where p.title_raw not ilike '%' || w || '%')
			-- "16gb": vale el tag o el titulo escrito junto o separado
			and not exists (
				select 1 from unnest(p_capacities) c
				where not (
					p.product_tags @> array['capacidad:' || c]
					or p.title_raw ilike '%' || c || '%'
					or p.title_raw ilike '%' || regexp_replace(c, '(gb|tb)$', ' \1') || '%'
				)
			)
	),
	counts as (
		select split_part(t, ':', 1) as key, split_part(t, ':', 2) as value, count(*) as total
		from matches m, unnest(m.product_tags) as t
		where cardinality(m.missed) < 2
			and (cardinality(m.missed) = 0 or m.missed[1] = split_part(t, ':', 1))
		group by 1, 2
	),
	grouped as (
		select key, jsonb_object_agg(value, total) as values from counts where value <> '' group by key
	)
	select coalesce(jsonb_object_agg(key, values), '{}'::jsonb) from grouped
$$;

-- solo la API (secret key) la puede llamar
revoke execute on function product_facets from public, anon, authenticated;
grant execute on function product_facets to service_role;

-- para que la API vea la funcion sin esperar
notify pgrst, 'reload schema';
