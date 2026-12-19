/**
 * Loads Cloudflare Turnstile on demand and resolves with a token.
 *
 * Nothing is fetched until a form is actually submitted: the homepage carries
 * several lead forms, and loading a third-party script (and a widget per form)
 * for every reader who never signs up would cost them for nothing.
 */
interface TurnstileApi {
	render(
		container: HTMLElement,
		options: {
			sitekey: string;
			action?: string;
			appearance?: "always" | "execute" | "interaction-only";
			callback: (token: string) => void;
			"error-callback"?: (code?: string) => void;
			"timeout-callback"?: () => void;
		},
	): string;
	remove(widgetId: string): void;
}

declare global {
	interface Window {
		turnstile?: TurnstileApi;
	}
}

const SCRIPT_URL =
	"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TOKEN_TIMEOUT_MS = 30_000;

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
	if (window.turnstile) return Promise.resolve(window.turnstile);
	if (loading) return loading;

	loading = new Promise<TurnstileApi>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = SCRIPT_URL;
		script.async = true;
		script.onload = () =>
			window.turnstile
				? resolve(window.turnstile)
				: reject(new Error("turnstile missing after load"));
		script.onerror = () => {
			// Cleared so a later submit can try again instead of reusing a failure.
			loading = null;
			reject(new Error("turnstile failed to load"));
		};
		document.head.append(script);
	});
	return loading;
}

/**
 * Runs the check inside `slot` and resolves with a single-use token.
 * "interaction-only" keeps the widget invisible unless Cloudflare decides the
 * visitor has to click something. A token is good for one request, so the
 * widget is removed afterwards and every submit gets a fresh one.
 */
export async function getTurnstileToken(
	slot: HTMLElement,
	siteKey: string,
	action: string,
): Promise<string> {
	const turnstile = await loadTurnstile();

	return new Promise<string>((resolve, reject) => {
		let widgetId = "";
		const finish = (action: () => void) => {
			window.clearTimeout(timer);
			action();
		};
		const timer = window.setTimeout(
			() => finish(() => reject(new Error("turnstile timed out"))),
			TOKEN_TIMEOUT_MS,
		);

		widgetId = turnstile.render(slot, {
			sitekey: siteKey,
			// Echoed back by siteverify; the server only accepts its own action.
			action,
			appearance: "interaction-only",
			callback: (token) =>
				finish(() => {
					resolve(token);
					// After the token is handed over, so the next submit starts clean.
					window.setTimeout(() => {
						try {
							turnstile.remove(widgetId);
						} catch {
							/* already gone */
						}
					}, 0);
				}),
			// Cloudflare's code says why: 110200 is a hostname the widget is not
			// configured for, 300xxx and 600xxx are a challenge that did not pass.
			// Logged because from the outside every failure looks the same.
			"error-callback": (code) =>
				finish(() => {
					console.warn(`[turnstile] error ${code ?? "unknown"}`);
					reject(new Error(`turnstile error ${code ?? "unknown"}`));
				}),
			"timeout-callback": () => finish(() => reject(new Error("turnstile timeout"))),
		});
	});
}
