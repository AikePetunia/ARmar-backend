import { Router } from "express";
import { parseProductParams } from "../products/params.ts";
import { searchProducts } from "../products/search.ts";
import { getFacets } from "../products/facets.ts";
import { cacheInCdn } from "../utils/cdnCache.ts";
import type { Db } from "../../types/database.ts";

export const createProductRouter = ({ supabase }: { supabase: Db }) => {
	const productController = Router();

	productController.get("/", async (req, res) => {
		const startedAt = Date.now();
		try {
			const params = parseProductParams(req.query);
			if (params.storeId === false) {
				return res.status(400).json({ error: "store_id inválido" });
			}

			const [{ hits, total }, facets] = await Promise.all([
				searchProducts(supabase, params),
				getFacets(supabase, params),
			]);

			if (facets) cacheInCdn(res);
			res.json({
				hits,
				facets,
				query: params.userQ,
				processingTimeMs: Date.now() - startedAt,
				limit: params.limit,
				offset: params.offset,
				estimatedTotalHits: total,
				totalHits: total,
			});
		} catch (e) {
			console.log("error", e);
			res.status(500).json({ error: "Error interno del servidor" });
		}
	});

	return productController;
};
