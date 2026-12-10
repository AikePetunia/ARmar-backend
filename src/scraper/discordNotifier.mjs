import dotenv from "dotenv";
dotenv.config();

const COLORS = { success: 3066993, failed: 15158332 };

// En GitHub Actions estas variables existen solas: sirven para linkear el run desde Discord
function githubRunUrl() {
	const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
	if (!GITHUB_RUN_ID) return null;
	return `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
}

// stats es el resumen que devuelve scrapeStores()
function scrapeFields(s) {
	const fields = [
		{ name: "Productos", value: `${s.products} scrapeados\n${s.saved} guardados\n${s.deleted ?? "-"} purgados`, inline: true },
		{
			name: "Tiendas",
			value: `${s.storesOk} ok\n${s.storesNoProducts} sin productos\n${s.storesError} con error\n${s.disabled} deshabilitadas`,
			inline: true,
		},
		{
			name: "Páginas",
			value: `${s.pages} en total\n${s.pagesFailed} fallidas\n${(s.seconds / 60).toFixed(1)} min`,
			inline: true,
		},
	];
	if (s.badStores?.length) {
		fields.push({ name: "Para revisar", value: s.badStores.join(", ").slice(0, 1024) });
	}
	return fields;
}

/**
 * @param {object} options
 * @param {string} options.taskName
 * @param {"success" | "failed"} options.status
 * @param {object} [options.stats] resumen de scrapeStores(), o cualquier objeto { clave: valor }
 * @param {string} [options.error] mensaje de error
 */
export async function sendDiscordNotification({ taskName, status, stats, error }) {
	const webhook =
		status === "success"
			? process.env.DISCORD_WEBHOOK_SUCCESFUL_TASK
			: process.env.DISCORD_WEBHOOK_ERROR_TASK;
	if (!webhook) {
		console.warn(`Discord: no hay webhook configurado para "${status}", no se notifica`);
		return;
	}

	let fields = [];
	if (stats && taskName === "scrapeStores") fields = scrapeFields(stats);
	else if (stats) fields = Object.entries(stats).map(([name, value]) => ({ name, value: String(value), inline: true }));
	if (error) fields.push({ name: "Error", value: String(error).slice(0, 1024) });

	const runUrl = githubRunUrl();
	const payload = {
		username: "[ARmar] Tasks notifier",
		avatar_url: "https://armarfrontend.vercel.app/assets/eye-D1xYL9FF.gif",
		embeds: [
			{
				title: `${status === "success" ? "✅" : "❌"} ${taskName}`,
				...(runUrl && { url: runUrl }),
				color: COLORS[status],
				fields,
				timestamp: new Date().toISOString(),
				footer: { text: runUrl ? "GitHub Actions" : "Local" },
			},
		],
	};

	// que falle Discord nunca tiene que romper la tarea
	try {
		const response = await fetch(webhook, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
			signal: AbortSignal.timeout(10000),
		});
		if (!response.ok) console.error("Discord: no se pudo enviar:", response.status, response.statusText);
	} catch (e) {
		console.error("Discord: no se pudo enviar:", e.message);
	}
}
