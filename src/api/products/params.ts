import {
	sanitizeSearchQuery,
	toSearchTokens,
	sanitizeStoreId,
	sanitizeInteger,
	sanitizeSort,
	sanitizeStoreRoles,
	sanitizeTags,
	splitCapacities,
	splitType,
	toProvinceTags,
} from "../utils/safeQuery.ts";
import type { Request } from "express";

const MAX_PRICE = 22000000; // el producto más caro que vi es de 10m
const STOCK_DAYS = 999; // ultima vez visto hace 5 días
const MAX_LIMIT = 1000;
const MAX_OFFSET = 100000;

export type ProductParams = ReturnType<typeof parseProductParams>;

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
export function parseProductParams(query: Request["query"]) {
	const offset = sanitizeInteger(query.offset, { min: 0, max: MAX_OFFSET, fallback: 0 });
	let limit = sanitizeInteger(query.limit, { min: 1, max: MAX_LIMIT, fallback: 20 });
	if (limit > 30) {
		limit = 20;
	}

	const userQ = sanitizeSearchQuery(query.q);
	const { text: textWithType, capacities } = splitCapacities(userQ);
	const { text, type, typeTitles } = splitType(textWithType);

	const dateLimit = new Date();
	dateLimit.setDate(dateLimit.getDate() - STOCK_DAYS);

	return {
		offset,
		limit,
		userQ,
		searchTokens: toSearchTokens(text),
		capacities,
		type,
		typeTitles,
		storeId: sanitizeStoreId(query.store_id),
		priceMin: sanitizeInteger(query.minPrice, { min: 0, max: MAX_PRICE }),
		priceMax: sanitizeInteger(query.maxPrice, { min: 0, max: MAX_PRICE }),
		sort: sanitizeSort(query.sort),
		roles: sanitizeStoreRoles(query.role),
		tags: sanitizeTags(query.tag),
		provinceTags: toProvinceTags(query.province),
		dateLimitIso: dateLimit.toISOString(),
	};
}
