import { scrapeStores } from "./scraping/scrapeStores.ts";
import { sendDiscordNotification } from "./discordNotifier.ts";

try {
	const summary = await scrapeStores();
	const failed = summary.saved === 0 || summary.storesError > 0;
	await sendDiscordNotification({ taskName: "scrapeStores", status: failed ? "failed" : "success", stats: summary });
	// exit code 1 => el job de GitHub queda en rojo
	if (failed) process.exitCode = 1;
} catch (e) {
	console.error(e);
	await sendDiscordNotification({ taskName: "scrapeStores", status: "failed", error: (e as Error).message });
	process.exitCode = 1;
}

// recordartorio: correr tambien convertAndUploadImage.ts .
