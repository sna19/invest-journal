/**
 * Translation into Russian by Google's public endpoint (the one the translate widget uses) — no key, no account;
 * it may refuse or change, so every caller keeps the original and shows it when there is no translation.
 * One place for it: the company's description (market/about.ts) and the news titles (news/translate.ts).
 */
export type Translate = (text: string) => Promise<string | null>;
/** several lines at once: the answer has a translation for each line, or null where it could not be made */
export type TranslateLines = (lines: string[]) => Promise<(string | null)[]>;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ask(text: string): Promise<string | null> {
	const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ru&dt=t&q=${encodeURIComponent(text)}`, {
		headers: { 'User-Agent': 'Mozilla/5.0' },
		signal: AbortSignal.timeout(15_000)
	});
	if (!r.ok) return null;
	const j = (await r.json()) as [[string, string][]];
	return j[0].map((x) => x[0]).join('');
}

/** a text in parts of up to 1 800 letters by sentences */
export const googleTranslate: Translate = async (text) => {
	const parts: string[] = [];
	let cur = '';
	for (const s of text.split(/(?<=[.!?])\s+/)) {
		if ((cur + ' ' + s).length > 1800 && cur) (parts.push(cur), (cur = s));
		else cur = cur ? `${cur} ${s}` : s;
	}
	if (cur) parts.push(cur);
	const out: string[] = [];
	for (const p of parts) {
		const t = await ask(p);
		if (t === null) return null;
		out.push(t);
	}
	return out.join(' ').trim() || null;
};

/**
 * Several texts in one request (the endpoint takes `q` many times and answers with a translation for each, in order —
 * unlike lines joined into one text, which it may merge or split): up to 12 texts and 1 500 letters a request.
 * A request refused leaves its texts and all after them untranslated.
 */
export const googleLines: TranslateLines = async (lines) => {
	const clean = lines.map((l) => l.replace(/\s+/g, ' ').trim());
	const out: (string | null)[] = clean.map(() => null);
	let from = 0;
	while (from < clean.length) {
		let to = from;
		let size = 0;
		while (to < clean.length && to - from < 12 && (to === from || size + clean[to].length <= 1500)) size += clean[to++].length;
		const q = clean.slice(from, to).map((x) => `&q=${encodeURIComponent(x)}`).join('');
		const url = `https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=ru${q}`;
		const get = () => fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
		// the endpoint answers «too many» now and then without a reason one could see: one more try after a pause,
		// and no hurry between the requests
		if (from > 0) await pause(350);
		let r = await get();
		if (r?.status === 429) (await pause(1500), (r = await get()));
		if (!r?.ok) break;
		// [["перевод", "en"], …] — or bare strings when the language was not guessed
		const j = (await r.json().catch(() => null)) as (string | [string, string])[] | null;
		if (!Array.isArray(j) || j.length !== to - from) break;
		j.forEach((x, i) => (out[from + i] = (Array.isArray(x) ? x[0] : x)?.trim() || null));
		from = to;
	}
	return out;
};
