/**
 * Submits every lead form on the page in place.
 *
 * All of them post to /api/leads, which requires a Turnstile token once the
 * check is switched on. The token only exists in a browser that ran the widget,
 * so a form that posts natively is refused. This used to live inside one
 * component, which left the footer, /book and the "send a new link" forms
 * posting without a token: three dead forms the moment the check went live.
 * Any form marked data-lead-form now goes through the same path.
 */
import { getTurnstileToken } from "@/scripts/turnstile";

function enhance(form: HTMLFormElement) {
	form.addEventListener("submit", async (event) => {
		const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
		const errorEl = form.querySelector<HTMLElement>(".lead-error");
		if (button) {
			if (button.disabled) return;
			button.disabled = true;
			button.setAttribute("aria-busy", "true");
		}
		event.preventDefault();

		// Configuration lives on the slot the guard component renders.
		const slot = form.querySelector<HTMLElement>("[data-turnstile-slot]");
		const fail = () => {
			if (errorEl) {
				errorEl.textContent = slot?.dataset.errorText || "";
				errorEl.hidden = false;
			}
			if (button) {
				button.disabled = false;
				button.removeAttribute("aria-busy");
			}
		};

		const siteKey = slot?.dataset.sitekey;
		let response: Response;
		try {
			if (errorEl) errorEl.hidden = true;
			const payload: Record<string, unknown> = Object.fromEntries(new FormData(form));
			if (siteKey && slot) {
				// No token means the check did not pass or could not load. The
				// server would refuse the request anyway, so say so here.
				const token = await getTurnstileToken(
					slot,
					siteKey,
					slot.dataset.action || "lead",
				).catch(() => null);
				if (!token) return fail();
				payload.turnstileToken = token;
			}
			response = await fetch(form.action, {
				method: "POST",
				headers: { "Content-Type": "application/json", Accept: "application/json" },
				body: JSON.stringify(payload),
			});
		} catch {
			// Network trouble only. With the check on, a plain POST carries no
			// token and would be refused, so it is not a fallback worth taking.
			if (siteKey) return fail();
			form.submit();
			return;
		}

		// The server answered and said no (rate limit, failed check, bad input).
		// Re-posting natively would only show the reader raw JSON.
		if (!response.ok) return fail();

		// Someone who just left an e-mail does not need the guide pop-up.
		try {
			localStorage.setItem("svet-za-malo:guide-popup", String(Date.now()));
		} catch {
			/* no storage */
		}

		const success = form.parentElement?.querySelector<HTMLElement>(".lead-success");
		if (success) {
			form.hidden = true;
			success.hidden = false;
			return;
		}
		// Forms without an inline confirmation keep the page they always led to.
		const leadType = String(new FormData(form).get("leadType") || "ebook");
		window.location.href = `/book/success?lead=${encodeURIComponent(leadType)}`;
	});
}

document.querySelectorAll<HTMLFormElement>("form[data-lead-form]").forEach((form) => {
	// A page can carry several components that each load this module.
	if (form.dataset.leadFormReady) return;
	form.dataset.leadFormReady = "1";
	enhance(form);
});
