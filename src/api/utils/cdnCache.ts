import type { Response } from "express";

const CDN_CACHE = "public, max-age=0, s-maxage=600, stale-while-revalidate=3600";

export function cacheInCdn(res: Response) {
	res.set("Cache-Control", CDN_CACHE);
}
