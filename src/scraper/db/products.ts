// Todas las operaciones de base de datos que usa el scraper sobre productos.
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import type { Database, NewProduct } from "../../types/database.ts";
dotenv.config();

const supabase = createClient<Database>(
	process.env.SUPABASE_URL!,
	process.env.SUPABASE_SECRET_KEY!
);

export async function saveProducts(products: NewProduct[]) {
	const { error } = await supabase.from("products").upsert(products);
	if (error) throw error;
	return products.length;
}

/**
 * -> ¿Qué es missing?
 * "pasé 1 vez el scrapper, no vi el producto: missing++".
 *
 * ESTE CRITERIO PUEDE CAMBIAR DEMASIADO.
 *
 * -> ¿Cuándo un producto no se muestra más?:
 * last_scraped_at > 1 día && missing > 5
 *
 * -> Criterio para sacar un producto de la DB
 * last_scraped_at > 7 día && missing > 30.
 */
export async function incrementMissing(storeRuns: { store_id: string; run_id: number }[]) {
	console.log(`updating missing counters (${storeRuns.length} stores)...`);
	for (const run of storeRuns) {
		const { error } = await supabase.rpc("increment_missingv2", {
			p_store_id: run.store_id,
			p_current_run_id: run.run_id,
		});
		if (error) console.error(`Error incrementando missing para tienda ${run.store_id}:`, error.message);
	}
	console.log("missing counters updated");
}

// borra definitivamente productos de la db
export async function purgeProducts() {
	console.log("trying to delete old products...");
	// @ts-expect-error en la DB se llama purge_product, y el parametro p_mising_min: hoy no borra nada
	const { data, error } = await supabase.rpc("purge_products", { p_days_old: 7, p_missing_min: 30 });
	if (error) {
		console.log("error deleting product:", error.message);
		return null;
	}
	console.log(`deleted ${data} products`);
	return data;
}
