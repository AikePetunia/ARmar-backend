import pLimit from "p-limit";
import { groupTags } from "../utils/safeQuery.mjs";
import { MAX_MISSING, buildSearchQuery } from "./search.mjs";

const TAG_LISTS_TTL_MS = 5 * 60 * 1000;

// sin facetas la busqueda sigue andando
export async function getFacets(supabase, params) {
	const rpcParams = toRpcParams(params);
	const { data, error } = await supabase.rpc("product_facets", rpcParams);
	if (!error) return data;

	try {
		// la funcion no esta en la DB: se cuenta aca
		if (error.code === "PGRST202")
			return countFacets(await getTagLists(supabase, params, rpcParams), params.tags);
		throw error;
	} catch (e) {
		console.log("facets:", e.message);
		return null;
	}
}

function toRpcParams(params) {
	return {
		p_tokens: params.searchTokens,
		p_capacities: params.capacities,
		p_type: params.type,
		p_type_titles: params.typeTitles.map((title) => `%${title.replaceAll("*", "%")}%`),
		p_tags: params.tags,
		p_roles: params.roles,
		p_store_id: params.storeId,
		p_min_price: params.priceMin,
		p_max_price: params.priceMax,
		p_max_missing: MAX_MISSING,
		p_since: params.dateLimitIso,
		// solo si vino: sin provincia sigue andando la funcion vieja de la DB
		...(params.provinceTags.length > 0 && { p_province_tags: params.provinceTags }),
	};
}

// Tags de todos los productos de una busqueda. Se guardan las ultimas, asi cada click en un filtro no los vuelve a pedir
const tagLists = new Map();
async function getTagLists(supabase, params, { p_tags, p_since, ...search }) {
	const key = JSON.stringify(search);
	const saved = tagLists.get(key);
	if (saved && Date.now() - saved.at < TAG_LISTS_TTL_MS) return saved.lists;

	// Supabase devuelve hasta 1000 filas por consulta
	const getPage = async (page) => {
		const { data, count, error } = await buildSearchQuery(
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
	const pages = Array.from({ length: Math.max(Math.ceil(first.count / 1000) - 1, 0) }, (_, i) =>
		limit(() => getPage(i + 1))
	);
	const lists = [first, ...(await Promise.all(pages))].flatMap((page) => page.lists);

	tagLists.delete(key);
	tagLists.set(key, { lists, at: Date.now() });
	if (tagLists.size > 5) tagLists.delete(tagLists.keys().next().value);
	return lists;
}

// { tipo: { ram: 420 }, gen: { ddr5: 180 } }. En cada grupo se cuenta sin aplicar la seleccion de ese mismo
// grupo, asi el front puede ofrecer las otras opciones (igual que la funcion product_facets de la DB)
function countFacets(tagLists, selectedTags) {
	const groups = groupTags(selectedTags);
	const facets = {};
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
