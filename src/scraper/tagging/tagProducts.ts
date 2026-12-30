// mejor version (A futuro): con ML. por entrenamineto y reconocimiento d imagen

// Puntajes
const TITLE_START = 5; // "Mother Gigabyte ... DDR5" -> es un mother
const TITLE_ANY = 2; // "Logitech Mouse G203"
const URL_MATCH = 1.5; // .../perifericos/auriculares/ (menos que el titulo: la tienda a veces categoriza mal)
const NEGATED = -4; // "SIN COOLER", "Teclado c/cable", "pasta para procesador"
const MIN_SCORE = 1;

/*
 * tipo:     (uno solo, siempre el primero)
 *   teclado, mouse, mousepad, auricular, parlante, microfono, webcam, simulador,
 *   realidad_virtual, joystick, monitor, procesador, gpu, mother, ram, almacenamiento,
 *   fuente, gabinete, refrigeracion, pasta_termica, notebook, pc_armada, celular, consola,
 *   juego, red, camara, impresora, cable, silla, escritorio, figura, merch, ropa, energia,
 *   soporte, proyector, tablet, tableta_grafica, tv, streaming_equipo, iluminacion, keycap,
 *   switches, almohadilla, funda, juguete, electrodomestico, reloj, combo, otros
 * cat:      perifericos, accesorios, audio, streaming, setup, consolas, hardware, componentes,
 *           computadora, celulares, juegos, fuera_de_rubro, redes, seguridad, impresion,
 *           oficina, muebles, geek, coleccionable, video, almacenamiento, refrigeracion, energia
 * estado:   nuevo, usado, outlet (siempre hay uno)
 *
 * Segun el tipo (ver ATRIBUTOS):
 * gen:      ddr3, ddr4, ddr5
 * capacidad: 16gb, 1tb, ...       mhz: 3200, 5600, ...      formato: dimm, sodimm
 * clase:    ssd, hdd, microsd, pendrive                      interfaz: nvme, sata
 * pulgadas: 24, 27, 23.8, ...     hz: 144, 240, ...         panel: ips, va, tn, oled, qled
 * vram:     8gb, ...              chip: nvidia, amd, intel
 * watts:    650, ...              cert: white, bronze, silver, gold, platinum, titanium
 * cpu:      intel, amd            socket: am4, am5, lga1200, lga1700, lga1851
 * conexion: inalambrico           rasgo: rgb, gamer, mecanico, bluetooth, curvo, externo
 * para:     notebook, monitor, tv, auricular
 * incluye:  mother, ram, disco, gpu (combos y PCs armadas)
 */

// tipo: [palabras que lo identifican, tags relacionados]
const TYPES: Record<string, [RegExp, string[]]> = {
	teclado: [/\b(teclados?|keyboard)\b/, ["perifericos"]],
	mouse: [/\bmouse\b(?! ?pad)/, ["perifericos"]],
	mousepad: [/\b(mouse ?pad|pad mouse|pad gamer|pad ?mouse)\b/, ["perifericos", "accesorios"]],
	auricular: [/\b(auricular(es)?|headset)\b/, ["perifericos", "audio"]],
	parlante: [/\b(parlantes?|altavo(z|ces)|soundbar|barra de sonido)\b/, ["audio"]],
	microfono: [/\bmicrofonos?\b/, ["perifericos", "audio", "streaming"]],
	webcam: [/\b(webcam|camara web)\b/, ["perifericos", "streaming"]],
	simulador: [/\b(simulador(es)?|volante|pedalera|pedales|shifter|palanca de cambios|hotas|cockpit|butaca)\b/, ["perifericos", "setup"]],
	realidad_virtual: [/\b(realidad virtual|meta quest|oculus|ps ?vr2?|playstation vr2?|visor vr)\b/, ["perifericos", "consolas"]],
	joystick: [/\b(joystick|gamepad|joy-?con|dualsense)\b/, ["perifericos", "consolas"]],
	monitor: [/\bmonitor(es)?\b/, ["perifericos", "setup"]],

	procesador: [/\b(procesador(es)?|proces\.|microprocesador|micro (amd|intel)|ryzen [3579]|core i[3579]|intel i[3579]|i[3579][ -]?\d{4,5}[a-z]*|core ultra)(?!\w)/, ["hardware", "componentes"]],
	gpu: [/\b(placas? de video|rtx ?\d{4}|gtx ?\d{3,4}|radeon rx|rx ?\d{4})/, ["hardware", "componentes"]],
	mother: [/\b(mother(board)?|placa madre)\b/, ["hardware", "componentes"]],
	ram: [/\b(memorias?( ram)?(?!.*\b(micro ?sd|sd|pen ?drive|flash)\b)|ram|ddr[345])\b/, ["hardware", "componentes"]],
	almacenamiento: [/\b(ssd|hdd|nvme|disco (rigido|solido|duro)|pen ?drive|disco externo|micro ?sd|msd(?= \d))\b/, ["hardware", "almacenamiento"]],
	fuente: [/\bfuentes?\b/, ["hardware", "componentes"]],
	gabinete: [/\bgabinetes?\b/, ["hardware", "componentes"]],
	refrigeracion: [/\b(coolers?|base (notebook|refrigerante)|water ?cool(ing|er)|ventilador(es)?|refrigeracion|disipador)\b/, ["hardware", "refrigeracion"]],
	pasta_termica: [/\b((pasta|grasa) termica|thermal paste|pad termico)\b/, ["hardware", "refrigeracion"]],

	notebook: [/\b(notebook|laptop|chromebook|macbook)\b/, ["computadora"]],
	pc_armada: [/^(\w+ )?(pc|computadora|cpu armad[ao])\b|\bpc (armada|gamer)\b|\b(mini ?pc|gaming pc|workstation|all in one)\b/, ["computadora"]],
	celular: [/\b(celular(es)?|smartphone|iphone)\b/, ["celulares"]],
	consola: [/\b(consola|playstation [45]|nintendo switch|xbox series)\b/, ["consolas"]],
	juego: [/\b((?<!de )juego\b(?=.*\b(ps[345]|switch|xbox)\b)|juegos (fisicos|digitales|ps[345])|ps[345] ?(sec|digital|(- ?)?(fisico|seminuevo))|digital$)/, ["consolas", "juegos", "fuera_de_rubro"]],

	red: [/\b(router|switch \d+ puertos|placa (de )?(red|wifi)|archer|mesh|access point|repetidor|extensor|unifi|switch(?=.*\b(puertos?|\d{1,2}p|giga(bit)?|poe|10\/100|tp-?link)))\b/, ["redes"]],
	camara: [/\bcamaras?\b(?! web)/, ["seguridad"]],
	impresora: [/\b(impresora|toner|drum|cartucho|cartridge|tinta|resma|papel fotografico|scanner|escaner)s?\b/, ["impresion", "oficina"]],
	cable: [/\b(cable|adaptador|conversor|hub)\b/, ["accesorios"]],
	silla: [/\bsillas?\b/, ["setup", "muebles", "oficina"]],
	escritorio: [/\bescritorios?\b/, ["setup", "muebles", "oficina"]],
	figura: [/\b(figura|muneco|muneca|funko|peluche)\b/, ["geek", "coleccionable", "fuera_de_rubro"]],
	merch: [/\b(taza|llavero|cuadro|poster|manga|peluca|mochila)\b/, ["geek", "fuera_de_rubro"]],
	ropa: [/\b(remera|buzo|campera|gorra|indumentaria)\b/, ["fuera_de_rubro"]],

	energia: [/\b(ups|estabilizador|power ?bank|cargador|zapatilla|pilas?)\b/, ["energia", "accesorios"]],
	soporte: [/\bsoportes?\b/, ["setup", "accesorios"]],
	proyector: [/\bproyector\b/, ["video", "oficina"]],
	tablet: [/\b(tablet|ipad)\b/, ["computadora"]],
	tableta_grafica: [/\b(tableta (grafica|digitalizadora|de diseno))\b/, ["perifericos", "oficina"]],
	tv: [/\b(smart ?tv|televisor|tv box|tv led)\b/, ["video"]],
	streaming_equipo: [/\b(capturadora|stream ?deck|aro de luz|tripode)\b/, ["streaming", "setup"]],
	iluminacion: [/\b(lampara|velador|tira (de )?led|luz led|luces|guirnalda)\b/, ["setup"]],
	keycap: [/\b(keycaps?|teclas?)\b/, ["perifericos", "accesorios"]],
	switches: [/\bswitch(es)?\b(?=.*\b(gateron|outemu|kailh|cherry|mecanicos?|linear|lineal|clicky)\b)/, ["perifericos", "accesorios"]],
	almohadilla: [/\b(almohadillas?|ear ?pads?)\b/, ["accesorios", "audio"]],
	funda: [/\b(funda|estuche|protector|carry)\b/, ["accesorios"]],
	juguete: [/\b(juguete|lego(?!.*\b(ps[345]|switch|xbox|juego)\b)|cartas|pokemon tcg)\b/, ["geek", "fuera_de_rubro"]],
	electrodomestico: [/\b(licuadora|aspiradora|cafetera|freidora|balanza)\b/, ["fuera_de_rubro"]],
	reloj: [/\b(smart ?watch|smart ?band|reloj)\b/, ["accesorios"]],
};

// estado: uno solo; si el titulo dice las dos cosas gana "usado"
const CONDITIONS: Record<string, RegExp> = {
	usado: /\b(usad[oa]s?|semi ?nuev[oa]s?)\b/,
	outlet: /\b(outlet|open ?box|reacondicionad[oa]|refurbished)\b/,
};

// Extractores: reciben el titulo normalizado y devuelven "clave:valor" o null
type Extractor = (title: string) => string | null;
const extract = (key: string, regex: RegExp, format = (m: RegExpExecArray) => m[1]): Extractor => (title) => {
	const match = regex.exec(title);
	return match ? `${key}:${format(match)}` : null;
};
const flag = (key: string, value: string, regex: RegExp): Extractor => (title) => (regex.test(title) ? `${key}:${value}` : null);
// la primera opcion que aparezca en el titulo
const oneOf = (key: string, options: Record<string, RegExp>): Extractor => (title) => {
	const value = Object.keys(options).find((option) => options[option].test(title));
	return value ? `${key}:${value}` : null;
};

const gen = extract("gen", /\b(ddr[345])/);
const cpu = oneOf("cpu", { intel: /\b(intel|i[3579][ -]\d{4,5}[a-z]*|core ultra)\b/, amd: /\b(amd|ryzen)\b/ });
const socket = extract("socket", /\b(am[45])\b|\b(?:lga ?|s|socket )(1200|1700|1851)\b/, (m) => m[1] ?? `lga${m[2]}`);
const pulgadas = extract(
	"pulgadas",
	/\b([1-9]\d(?:[.,]\d)?) ?(?:"|''|¨|”|pulg)|\b(?:monitor|televisor|tv)(?: gamer| led| smart)* ([1-9]\d(?:[.,]\d)?)(?![\w.,])/,
	(m) => (m[1] ?? m[2]).replace(",", ".")
);
const hz = extract("hz", /\b(\d{2,3}) ?hz\b/);
const panel = extract("panel", /\b(ips|va|tn|oled|qled)\b/);
const mhz = extract("mhz", /\b(\d{4}) ?(?:mhz|mt\/s)|\bddr[345][ -](\d{4})\b/, (m) => m[1] ?? m[2]);
// "1024gb" y "1000gb" son "1tb", asi no quedan dos opciones para lo mismo
const capacidad = (gb: number) => {
	const base = [1000, 1024].find((k) => gb >= k && gb % k === 0);
	return base ? `${gb / base}tb` : `${gb}gb`;
};
// "2x8gb" es una memoria de 16gb
const capacidadRam = extract("capacidad", /\b(?:(\d) ?x ?)?(\d{1,3}) ?gb\b/, (m) => `${Number(m[1] ?? 1) * Number(m[2])}gb`);
const capacidadDisco = extract("capacidad", /\b(\d+(?:[.,]\d)?) ?(tb|gb)\b(?!\/s)/, (m) => {
	const amount = Number(m[1].replace(",", "."));
	return m[2] === "gb" ? capacidad(amount) : `${amount}tb`;
});
const formato: Extractor = (title) => (/\bso-?dimm\b|\b(notebook|laptop)\b/.test(title) ? "formato:sodimm" : "formato:dimm");
const inalambrico = flag("conexion", "inalambrico", /\b(inalambric[oa]s?|wireless|bluetooth|2\.4 ?g(hz)?)\b/);
const bluetooth = flag("rasgo", "bluetooth", /\bbluetooth\b/);
const para = [
	flag("para", "notebook", /(\bpara |\bp\/ ?)(notebook|laptop|nb)\b/),
	flag("para", "monitor", /\bmonitor(es)?\b/),
	flag("para", "tv", /\b(tv|televisor(es)?)\b/),
	flag("para", "auricular", /\bauricular(es)?\b/),
];

// valen para cualquier tipo
const COMUNES = [flag("rasgo", "rgb", /\ba?rgb\b/), flag("rasgo", "gamer", /\b(gamer|gaming)\b/)];

// que se busca en cada tipo. Para sumar un detalle: agregarlo a la lista del tipo
const ATRIBUTOS: Record<string, Extractor[]> = {
	ram: [gen, capacidadRam, mhz, formato],
	almacenamiento: [
		oneOf("clase", { microsd: /\bmicro ?sd|\bmsd\b/, pendrive: /\bpen ?drive\b/, ssd: /\bssd\b|disco solido|\bnvme\b/, hdd: /\bhdd\b|disco (rigido|duro)/ }),
		oneOf("interfaz", { nvme: /\bnvme\b/, sata: /\bsata/ }),
		capacidadDisco,
		flag("rasgo", "externo", /\bextern[oa]\b/),
		para[0],
	],
	monitor: [pulgadas, hz, panel, flag("rasgo", "curvo", /\bcurv[oa]\b/)],
	tv: [pulgadas, panel],
	notebook: [pulgadas, hz, gen, cpu],
	tablet: [pulgadas],
	gpu: [
		oneOf("chip", { nvidia: /\b(nvidia|geforce|rtx|gtx|gt ?\d{3,4})\b|\b(rtx|gtx) ?\d{4}/, amd: /\b(amd|radeon|rx ?\d{4})/, intel: /\b(intel|arc)\b/ }),
		extract("vram", /\b(\d{1,2}) ?gb?\b/, (m) => `${Number(m[1])}gb`),
	],
	fuente: [
		extract("watts", /\b(\d{3,4}) ?w(?:atts)?\b/),
		extract("cert", /\b(white|bronze|silver|gold|platinum|titanium)\b/),
	],
	procesador: [cpu, socket],
	mother: [cpu, socket, gen],
	refrigeracion: [socket, para[0]],
	combo: [cpu, socket, gen],
	pc_armada: [cpu, gen],
	teclado: [inalambrico, bluetooth, flag("rasgo", "mecanico", /\bmecanic[oa]s?\b/)],
	mouse: [inalambrico, bluetooth],
	auricular: [inalambrico, bluetooth],
	parlante: [inalambrico, bluetooth],
	joystick: [inalambrico, bluetooth],
	microfono: [inalambrico, bluetooth],
	simulador: [inalambrico],
	soporte: para,
	funda: para,
	almohadilla: para,
	cable: para,
	energia: para,
};

// que trae un combo o una PC armada: asi tipo:ram devuelve solo memorias sueltas
const CONTENTS: Record<string, RegExp> = {
	mother: /\bmother(board)?\b|\b[abhxz]\d{3}m?\b/,
	ram: /\bram\b|\bddr[345]\b|\bmemoria\b|\b(8|16|32|64) ?gb?\b/,
	disco: /\b(ssd|nvme|hdd|disco)\b|\bm\.?2\b|\b(240|480|500|512|960) ?(gb)?\b|\b[12] ?tb\b/,
	gpu: /\b(rtx|gtx)\b|\brx ?\d{4}|radeon rx|placa de video/,
};

function attributeTags(title: string, type: string) {
	const tags = [...COMUNES, ...(ATRIBUTOS[type] ?? [])].map((read) => read(title)).filter((tag) => tag !== null);

	if (type === "combo" || type === "pc_armada") {
		// titleScore descarta lo que viene despues de "sin" ("PC sin ram")
		for (const [part, regex] of Object.entries(CONTENTS)) {
			if ((titleScore(title, regex)?.score ?? 0) > 0) tags.push(`incluye:${part}`);
		}
	}
	return tags;
}

const normalize = (text: string | null | undefined) =>
	(text ?? "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/\s+/g, " ") // algunas tiendas mandan saltos de linea en el titulo
		.trim();

function urlText(url: string | null | undefined) {
	try {
		const { pathname, search } = new URL(url ?? "");
		return normalize(decodeURIComponent(pathname + search)).replace(/[-_/]+/g, " ");
	} catch {
		return "";
	}
}

// las URLs suelen estar en plural ("/cables/", "/monitores/"), se prueba tambien en singular
function urlMatches(url: string, regex: RegExp) {
	return [url, url.replace(/s\b/g, ""), url.replace(/es\b/g, "")].some((text) => regex.test(text));
}

// varios componentes juntos ("Ryzen 5 5600G 16GB SSD 480", "Kit Mother + Procesador") son un combo, no una PC
function isComponentCombo(title: string, rawTitle: string, type: string) {
	const mentions = (name: string) => (titleScore(title, TYPES[name][0])?.score ?? 0) > 0;
	if (!mentions("procesador")) return false;

	if (["procesador", "ram", "almacenamiento"].includes(type) && /\b(ssd|nvme|hdd)\b|\b(8|16|32|64) ?gb\b/.test(title)) return true;
	// los mothers nombran procesadores compatibles, por eso se pide "+", "combo" o "kit"
	return ["procesador", "mother", "pc_armada"].includes(type) && mentions("mother") && /\+|^\s*(combo|kit|actualizacion)\b/i.test(rawTitle);
}

// juegos y accesorios tambien nombran la plataforma ("Stray Juego Nintendo Switch", "Pro Controller Nintendo Switch 2")
function consoleOrGame(title: string) {
	if (/\bconsola\b/.test(title) && !/(\bpara|\bp\/) ?consola|^juego/.test(title)) return "consola";
	if (/^juego\b|\bfisico\b/.test(title)) return "juego";
	if (/\b(joysticks?|control|controller|controles|mandos?|joy-?cons?)\b/.test(title)) return "joystick";
	if (/\b(estuche|funda|carcasa|protector|bolso)\b/.test(title)) return "funda";
	if (/\b(accesorios?|base|cargador|suscripcion|tarjeta|gift ?card|membresia)\b/.test(title)) return "otros";
	if (/\bjuegos?\b/.test(title)) return "juego";
	// la consola arranca con su nombre, el juego arranca con el suyo
	return /^((sony|microsoft|outlet|usad[oa]|nuev[oa]) )*(nintendo switch|playstation|xbox|ps[45])\b/.test(title) ? "consola" : "juego";
}

function titleScore(title: string, regex: RegExp) {
	const match = regex.exec(title);
	if (!match) return null;

	const before = title.slice(0, match.index);
	if (/(\bsin|\bs\/|\bc\/|\bcon|\bpara)\s*$/.test(before)) return { score: NEGATED, index: match.index };

	return { score: match.index === 0 ? TITLE_START : TITLE_ANY, index: match.index };
}

export function tagProduct(titleRaw: string | null | undefined, sourceUrl: string | null | undefined): string[] {
	const title = normalize(titleRaw)
		.replace(/cooler ?master/g, "coolermaster")
		.replace(/^(combo|kit)( de)? /, ""); // "Combo Teclado y Mouse" empieza en "teclado"
	const url = urlText(sourceUrl);

	let best: { type: string; score: number; index: number } | null = null;
	for (const [type, [regex]] of Object.entries(TYPES)) {
		const inTitle = titleScore(title, regex);
		const score = (inTitle?.score ?? 0) + (urlMatches(url, regex) ? URL_MATCH : 0);
		const index = inTitle?.index ?? Infinity;

		if (score < MIN_SCORE) continue;
		// empate: gana el que aparece antes en el titulo
		if (!best || score > best.score || (score === best.score && index < best.index)) {
			best = { type, score, index };
		}
	}

	let type = best?.type ?? "otros";
	let related = best ? TYPES[type][1] : [];
	if (type === "consola") {
		type = consoleOrGame(title);
		related = TYPES[type]?.[1] ?? ["consolas", "accesorios"];
	}
	if (best && isComponentCombo(title, titleRaw ?? "", type)) [type, related] = ["combo", ["hardware", "componentes"]];

	const condition = Object.keys(CONDITIONS).find((c) => CONDITIONS[c].test(title) || CONDITIONS[c].test(url)) ?? "nuevo";

	return [`tipo:${type}`, ...related.map((r) => `cat:${r}`), `estado:${condition}`, ...attributeTags(title, type)];
}
