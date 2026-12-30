import pLimit from "p-limit";
import { groupTags, HOGAR } from "../utils/safeQuery.ts";
import { MAX_MISSING, buildSearchQuery } from "./search.ts";
import type { ProductParams } from "./params.ts";
import type { Db, Facets, Product } from "../../types/database.ts";

const TAG_LISTS_TTL_MS = 5 * 60 * 1000;

// sin facetas la busqueda sigue andando
export async function getFacets(supabase: Db, params: ProductParams): Promise<Facets | null> {
	try {
		// la funcion de la DB no sabe buscar hogar junto a otro rol o a una provincia: se cuenta aca
		const { roles, provinceTags } = params;
		if (!roles.includes(HOGAR) || (roles.length === 1 && provinceTags.length === 0)) {
			const { data, error } = await supabase.rpc("product_facets", toRpcParams(params));
			if (!error) return data;
			// PGRST202: la funcion no esta en la DB
			if (error.code !== "PGRST202") throw error;
		}
		return countFacets(await getTagLists(supabase, params), params.tags);
	} catch (e) {
		console.log("facets:", (e as Error).message);
		return null;
	}
}

function toRpcParams(params: ProductParams) {
	const isHogar = params.roles.includes(HOGAR);
	return {
		p_tokens: params.searchTokens,
		p_capacities: params.capacities,
		p_type: params.type,
		p_type_titles: params.typeTitles.map((title) => `%${title.replaceAll("*", "%")}%`),
		p_tags: params.tags,
		p_roles: isHogar ? [] : params.roles,
		p_store_id: params.storeId || null,
		p_min_price: params.priceMin,
		p_max_price: params.priceMax,
		p_max_missing: MAX_MISSING,
		p_since: params.dateLimitIso,
		// se llama asi porque nacio para la provincia, pero compara contra todo stores.tags
		p_province_tags: isHogar ? [HOGAR] : params.provinceTags,
	};
}

// Tags de todos los productos de una busqueda. Se guardan las ultimas, asi cada click en un filtro no los vuelve a pedir
const tagLists = new Map<string, { lists: string[][]; at: number }>();
async function getTagLists(supabase: Db, params: ProductParams) {
	// afuera de la clave queda lo que no cambia que productos se cuentan
	const { userQ, tags, sort, offset, limit: _limit, dateLimitIso, ...search } = params;
	const key = JSON.stringify(search);
	const saved = tagLists.get(key);
	if (saved && Date.now() - saved.at < TAG_LISTS_TTL_MS) return saved.lists;

	// Supabase devuelve hasta 1000 filas por consulta
	const getPage = async (page: number) => {
		const { data, count, error } = await buildSearchQuery<Pick<Product, "product_tags">>(
			supabase,
			params,
			"product_tags, stores!fk_store!inner()",
			page === 0
		)
			.order("listing_id")
			.range(page * 1000, page * 1000 + 999);
		if (error) throw error;
		return { lists: data.map((product) => product.product_tags ?? []), count };
	};
	const first = await getPage(0);
	const limit = pLimit(8);
	const pages = Array.from(
		{ length: Math.max(Math.ceil((first.count ?? 0) / 1000) - 1, 0) },
		(_, i) => limit(() => getPage(i + 1))
	);
	const lists = [first, ...(await Promise.all(pages))].flatMap((page) => page.lists);

	tagLists.delete(key);
	tagLists.set(key, { lists, at: Date.now() });
	if (tagLists.size > 5) tagLists.delete(tagLists.keys().next().value!);
	return lists;
}

// { tipo: { ram: 420 }, gen: { ddr5: 180 } }. En cada grupo se cuenta sin aplicar la seleccion de ese mismo
// grupo, asi el front puede ofrecer las otras opciones (igual que la funcion product_facets de la DB)
function countFacets(tagLists: string[][], selectedTags: string[]) {
	const groups = groupTags(selectedTags);
	const facets: Facets = {};
	for (const tags of tagLists) {
		const missed = groups.filter((group) => !group.some((tag) => tags.includes(tag)));
		if (missed.length > 1) continue;

		const onlyKey = missed[0]?.[0].split(":")[0];
		for (const tag of tags) {
			const [key, value] = tag.split(":");
			if (!value || (onlyKey && key !== onlyKey)) continue;
			facets[key] ??= {};
			facets[key][value] = (facets[key][value] ?? 0) + 1;
		}
	}
	return facets;
}
