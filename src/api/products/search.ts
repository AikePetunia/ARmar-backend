import { getProductImage, getStoreImage } from "../utils/images.ts";
import { groupTags, HOGAR } from "../utils/safeQuery.ts";
import type { ProductParams } from "./params.ts";
import type { Db, Product, Store } from "../../types/database.ts";

export const MAX_MISSING = 999; // producto 10 veces que no se vio, "no esta en stock"

const PRODUCT_SELECT = `
	listing_id,
	store_id,
	product_url,
	title_raw,
	product_tags,
	last_price,
	has_image,
	image_in_r2,
	image_url,
	stores!fk_store!inner (
		store_name,
		store_url,
		trust_factor
	)
`;

type ProductHit = Pick<
	Product,
	| "listing_id"
	| "store_id"
	| "product_url"
	| "title_raw"
	| "product_tags"
	| "last_price"
	| "has_image"
	| "image_in_r2"
	| "image_url"
> & { stores: Pick<Store, "store_name" | "store_url" | "trust_factor"> | null };

// todos los filtros menos los tags
export function buildSearchQuery<Row>(
	supabase: Db,
	params: ProductParams,
	select: string,
	withCount: boolean
) {
	let query = supabase
		.from("products")
		.select<string, Row>(select, withCount ? { count: "exact" } : undefined)
		.lt("missing", MAX_MISSING)
		.gte("last_scraped_at", params.dateLimitIso);

	// el titulo tiene que contener todas las palabras buscadas
	for (const token of params.searchTokens) {
		query = query.ilike("title_raw", `%${token}%`);
	}

	// "tarjeta grafica": el tag, porque los titulos dicen "Placa de Video" o solo "RTX 5070"
	if (params.type) {
		const titles = params.typeTitles.map((title) => `,title_raw.ilike."*${title}*"`).join("");
		query = query.or(`product_tags.cs.{"tipo:${params.type}"}${titles}`);
	}

	// capacidades: el tag, o el titulo escrito "16gb" o "16 gb"
	for (const capacity of params.capacities) {
		const spaced = capacity.replace(/(gb|tb)$/, " $1");
		query = query.or(
			`product_tags.cs.{"capacidad:${capacity}"},title_raw.ilike.*${capacity}*,title_raw.ilike."*${spaced}*"`
		);
	}

	if (params.storeId) {
		query = query.eq("store_id", params.storeId);
	}
	// la tienda tiene que tener al menos uno de los roles pedidos
	if (params.roles.includes(HOGAR)) {
		query = query.or(`store_role.ov.{${params.roles.join(",")}},tags.cs.{${HOGAR}}`, {
			referencedTable: "stores",
		});
	} else if (params.roles.length > 0) {
		query = query.overlaps("stores.store_role", params.roles);
	}
	if (params.provinceTags.length > 0) {
		query = query.overlaps("stores.tags", params.provinceTags);
	}
	if (params.priceMin !== null) {
		query = query.gte("last_price", params.priceMin);
	}
	if (params.priceMax !== null) {
		query = query.lte("last_price", params.priceMax);
	}
	return query;
}

export async function searchProducts(supabase: Db, params: ProductParams) {
	const { tags, sort, offset, limit } = params;

	let query = buildSearchQuery<ProductHit>(supabase, params, PRODUCT_SELECT, true);
	for (const group of groupTags(tags)) {
		query = query.overlaps("product_tags", group);
	}

	if (sort) {
		query = query.order(sort.column, { ascending: sort.ascending, nullsFirst: false });
	} else {
		query = query.order("stores(trust_factor)", { ascending: false, nullsFirst: false });
	}

	const { data, count, error } = await query
		.order("listing_id", { ascending: true })
		.range(offset, offset + limit - 1);
	if (error) throw error;

	const hits = (data || []).map(toHit);
	return { hits, total: count ?? hits.length };
}

// al tener que esperar, promises, de awaits de tener imagenes en cloudflare, el obtener informacion de los productos hace que se tarde una locuta
function toHit({ stores, ...product }: ProductHit) {
	return {
		...product,
		store_name: stores?.store_name ?? null,
		store_url: stores?.store_url ?? null,
		trust_factor: stores?.trust_factor ?? null,
		image_url: product.image_in_r2 ? getProductImage(product.listing_id) : null,
		store_image_url: getStoreImage(product.store_id),
	};
}
