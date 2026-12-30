const CDN_CACHE = "public, max-age=0, s-maxage=600, stale-while-revalidate=3600";

export function cacheInCdn(res) {
	res.set("Cache-Control", CDN_CACHE);
}
