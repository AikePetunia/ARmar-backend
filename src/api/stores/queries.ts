import { getProductImage, getStoreImage } from "../utils/images.ts";
import type { Db } from "../../types/database.ts";

const STORE_SELECT = `
	store_id,
	store_name,
	store_url,
	trust_factor,
	store_role,
	tags,
	products!fk_store (
		listing_id,
		store_id,
		has_image,
		image_in_r2,
		product_url,
		title_raw,
		last_price
	)
`;

export async function searchStores(
	supabase: Db,
	{ userQ, offset, limit }: { userQ: string; offset: number; limit: number }
) {
	let query = supabase
		.from("stores")
		.select("store_id, store_name, trust_factor", { count: "exact" });

	if (userQ) {
		query = query.ilike("store_name", `%${userQ}%`);
	}

	const { data, count, error } = await query
		.order("trust_factor", { ascending: false, nullsFirst: false })
		.order("store_id", { ascending: true })
		.range(offset, offset + limit - 1);

	if (error) throw error;

	const hits = (data || []).map((store) => ({
		...store,
		store_image_url: getStoreImage(store.store_id),
	}));
	return { hits, total: count ?? hits.length };
}

// dame los datos completos de la tienda y sus productos relacionados.
// limitado a 10 productos.
export async function getStoreWithProducts(
	supabase: Db,
	{ storeId, page }: { storeId: string; page: number }
) {
	//paginado
	const limit = 150;
	const from = (page - 1) * limit;
	const to = from + limit - 1;

	//fecha para stock
	const dateLimit = new Date();
	dateLimit.setDate(dateLimit.getDate() - 3);
	const dateLimitIso = dateLimit.toISOString();

	const { data, error } = await supabase
		.from("stores")
		.select(STORE_SELECT)
		.eq("store_id", storeId)
		.lt("products.missing", 50) // producto 5 veces que no se vio, "no existe".
		.gte("products.last_scraped_at", dateLimitIso)
		.range(from, to, { foreignTable: "products" })
		.single();

	if (error) throw error;

	return {
		...data,
		store_image_url: getStoreImage(data.store_id),
		products: (data.products || []).map((product) => ({
			...product,
			image_url: product.image_in_r2 ? getProductImage(product.listing_id) : null,
		})),
	};
}
