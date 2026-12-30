import { Router } from "express";
import { cacheInCdn } from "../utils/cdnCache.ts";
import { getStoreImage } from "../utils/images.ts";
import { sanitizeSearchQuery, sanitizeStoreId, sanitizeInteger } from "../utils/safeQuery.ts";
import { searchStores, getStoreWithProducts } from "../stores/queries.ts";
import type { Db } from "../../types/database.ts";

//http://localhost:3000/stores/armytech?page=1 ... http://localhost:3000/stores/armytech?page=2
export const createStoreRouter = ({ supabase }: { supabase: Db }) => {
	const storesRouter = Router();

	storesRouter.get("/images/:store_id", async (req, res) => {
		const storeId = req.params.store_id;
		const imagePath = getStoreImage(storeId);

		if (!imagePath) {
			return res.status(404).json({ error: "Imagen de la tienda no encontrada" });
		}

		res.sendFile(imagePath);
	});

	// obtiene todas las tiendas
	storesRouter.get("/", async (req, res) => {
		try {
			const userQ = sanitizeSearchQuery(req.query.q);
			const offset = sanitizeInteger(req.query.offset, { min: 0, max: 100000, fallback: 0 });
			const limit = 999;
			const { hits, total } = await searchStores(supabase, { userQ, offset, limit });

			cacheInCdn(res);
			res.json({
				hits,
				query: userQ,
				offset,
				limit,
				estimatedTotalHits: total,
				totalHits: total,
			});
		} catch (e) {
			res.status(500).json({ error: "Error interno del servidor" });
		}
	});

	storesRouter.get("/:id", async (req, res) => {
		try {
			const storeId = sanitizeStoreId(req.params.id);
			if (!storeId) {
				return res.status(400).json({ error: "store_id inválido" });
			}
			const page = sanitizeInteger(req.query.page, { min: 1, max: 100000, fallback: 1 });

			const store = await getStoreWithProducts(supabase, { storeId, page });
			cacheInCdn(res);
			res.json(store);
		} catch (e) {
			console.error("ERROR REAL DE SUPABASE:", e);
			res.status(500).json({ error: "error interno del servidor" });
		}
	}); // obtiene la información completa

	return storesRouter;
};
