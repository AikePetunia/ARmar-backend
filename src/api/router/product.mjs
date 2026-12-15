import { Router } from "express";
import { getProductImage, getStoreImage } from "../utils/images.mjs";
import {
	sanitizeSearchQuery,
	toSearchTokens,
	sanitizeStoreId,
	sanitizeInteger,
	sanitizeSort,
	sanitizeStoreRoles,
	sanitizeTags,
	groupTags,
	splitCapacities,
} from "../utils/safeQuery.mjs";

const MAX_PRICE = 10000000; // el producto más caro que vi es de 10m
const MAX_MISSING = 999; // producto 10 veces que no se vio, "no esta en stock"
const STOCK_DAYS = 999; // ultima vez visto hace 5 días
const MAX_LIMIT = 1000;
const MAX_OFFSET = 100000;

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

export const createProductRouter = ({ supabase }) => {
	const productController = Router();

	// sin facetas la busqueda sigue andando (ej: todavia no se creo la funcion en la DB)
	const getFacets = async (params) => {
		const { data, error } = await supabase.rpc("product_facets", params);
		if (error) {
			console.log("facets:", error.message);
			return null;
		}
		return data;
	};

	productController.get("/", async (req, res) => {
		const startedAt = Date.now();
		try {
			let currentOffset = sanitizeInteger(req.query.offset, {
				min: 0,
				max: MAX_OFFSET,
				fallback: 0,
			});

			let limit = sanitizeInteger(req.query.limit, { min: 1, max: MAX_LIMIT, fallback: 20 });
			if (limit > 30) {
				limit = 20;
			}

			/*
			! filtros por:
			* store_id 			 		     /products?q={search}&store_id=armytech
			* store_role (cualquiera)	     /products?role=componentes,consolas
			* tags (clave:valor)             /products?tag=tipo:ram,gen:ddr5
			*   mismo grupo = cualquiera, grupos distintos = todos. La respuesta trae facets
			* trust_factor  	 			 /products?q={search}&sort=trust_factor:desc
		    * relevance  					 /products?q={search}
			* el precio: [
			*  "precio más bajo",			 /products?q=mouse&sort=last_price:desc
			*  "precio mas alto", 		     /products?q=ram&sort=last_price:asc
			*  "rango de precio[MIN, MAX]"   /products?q={search}&minPrice=100000&maxPrice=250000
			]
			todos:
			* categoria de producto <- No implementado en ningún lado xd
			* Marca de producto
			*/

			const userQ = sanitizeSearchQuery(req.query.q);
			const { text, capacities } = splitCapacities(userQ);
			const searchTokens = toSearchTokens(text);

			const storeId = sanitizeStoreId(req.query.store_id);
			if (storeId === false) {
				return res.status(400).json({ error: "store_id inválido" });
			}

			const priceMin = sanitizeInteger(req.query.minPrice, { min: 0, max: MAX_PRICE });
			const priceMax = sanitizeInteger(req.query.maxPrice, { min: 0, max: MAX_PRICE });
			const sort = sanitizeSort(req.query.sort);
			const roles = sanitizeStoreRoles(req.query.role);
			const tags = sanitizeTags(req.query.tag);

			const dateLimit = new Date();
			dateLimit.setDate(dateLimit.getDate() - STOCK_DAYS);
			const dateLimitIso = dateLimit.toISOString();

			// todo: hacer un filtro para excluir paginas que son de decoracion (shibuya) o armadoras de pcs.
			let query = supabase
				.from("products")
				.select(PRODUCT_SELECT, { count: "exact" })
				.lt("missing", MAX_MISSING)
				.gte("last_scraped_at", dateLimitIso);

			// el titulo tiene que contener todas las palabras buscadas
			for (const token of searchTokens) {
				query = query.ilike("title_raw", `%${token}%`);
			}

			// capacidades: el tag, o el titulo escrito "16gb" o "16 gb"
			for (const capacity of capacities) {
				const spaced = capacity.replace(/(gb|tb)$/, " $1");
				query = query.or(
					`product_tags.cs.{"capacidad:${capacity}"},title_raw.ilike.*${capacity}*,title_raw.ilike."*${spaced}*"`
				);
			}

			if (storeId) {
				query = query.eq("store_id", storeId);
			}
			// la tienda tiene que tener al menos uno de los roles pedidos
			if (roles.length > 0) {
				query = query.overlaps("stores.store_role", roles);
			}
			for (const group of groupTags(tags)) {
				query = query.overlaps("product_tags", group);
			}
			if (priceMin !== null) {
				query = query.gte("last_price", priceMin);
			}
			if (priceMax !== null) {
				query = query.lte("last_price", priceMax);
			}

			if (sort) {
				query = query.order(sort.column, { ascending: sort.ascending, nullsFirst: false });
			} else {
				query = query.order("stores(trust_factor)", { ascending: false, nullsFirst: false });
			}
			query = query.order("listing_id", { ascending: true });

			const [{ data, count, error }, facets] = await Promise.all([
				query.range(currentOffset, currentOffset + limit - 1),
				getFacets({
					p_tokens: searchTokens,
					p_capacities: capacities,
					p_tags: tags,
					p_roles: roles,
					p_store_id: storeId,
					p_min_price: priceMin,
					p_max_price: priceMax,
					p_max_missing: MAX_MISSING,
					p_since: dateLimitIso,
				}),
			]);
			if (error) throw error;

			// al tener que esperar, promises, de awaits de tener imagenes en cloudflare, el obtener informacion de los productos hace que se tarde una locuta
			const enrichedHits = (data || []).map(({ stores, ...product }) => ({
				...product,
				store_name: stores?.store_name ?? null,
				store_url: stores?.store_url ?? null,
				trust_factor: stores?.trust_factor ?? null,
				image_url: product.image_in_r2 ? getProductImage(product.listing_id) : null,
				store_image_url: getStoreImage(product.store_id),
			}));

			res.json({
				hits: enrichedHits,
				facets,
				query: userQ,
				processingTimeMs: Date.now() - startedAt,
				limit,
				offset: currentOffset,
				estimatedTotalHits: count ?? enrichedHits.length,
				totalHits: count ?? enrichedHits.length,
			});
		} catch (e) {
			console.log("error", e);
			res.status(500).json({ error: "Error interno del servidor" });
		}
	});

	return productController;
};
