export interface BankTransferConfig {
	accountNumber?: string;
	bankCode?: string;
	iban?: string;
	bic?: string;
	accountName?: string;
	amount?: string;
	currency?: string;
	message?: string;
	contactEmail?: string;
}

export interface BankTransferDetails {
	accountDisplay: string;
	iban: string;
	bic: string;
	accountName: string;
	amount: string;
	currency: string;
	message: string;
	variableSymbol: string;
	contactEmail: string;
	spaydPayload: string;
}

function sanitizeValue(value = "") {
	return value.replace(/\*/g, " ").trim();
}

export function formatBankAccount(accountNumber = "", bankCode = "") {
	const normalizedAccountNumber = accountNumber.trim();
	const normalizedBankCode = bankCode.trim();
	if (!normalizedAccountNumber && !normalizedBankCode) return "";
	if (!normalizedBankCode) return normalizedAccountNumber;
	return `${normalizedAccountNumber}/${normalizedBankCode}`;
}

/**
 * A Czech IBAN is the domestic account number rearranged, plus two check
 * digits, so it can be worked out rather than configured twice:
 * CZ, check digits, bank code (4), prefix (6), number (10).
 * Returns an empty string for anything that is not a plain Czech account.
 */
export function czechIban(accountNumber = "", bankCode = ""): string {
	const code = bankCode.trim();
	const match = accountNumber.trim().match(/^(?:(\d{1,6})-)?(\d{2,10})$/);
	if (!match || !/^\d{4}$/.test(code)) return "";

	const bban = `${code}${(match[1] ?? "").padStart(6, "0")}${match[2].padStart(10, "0")}`;
	// ISO 13616: move "CZ00" to the end with C=12 and Z=35, take mod 97.
	const remainder = BigInt(`${bban}123500`) % 97n;
	const check = String(98n - remainder).padStart(2, "0");
	return `CZ${check}${bban}`;
}

export function normalizePaymentAmount(amount = "") {
	const normalized = amount.replace(/,/g, ".").match(/\d+(?:\.\d{1,2})?/);
	if (!normalized) return "";
	return Number(normalized[0]).toFixed(2);
}

export function createVariableSymbol(seed: string) {
	const normalizedSeed = seed.trim().toLowerCase();
	if (!normalizedSeed) return "";

	let hash = 0;
	for (const char of normalizedSeed) {
		hash = (hash * 31 + char.charCodeAt(0)) % 10000000000;
	}

	return String(hash).padStart(10, "0");
}

export function buildBankTransferDetails(
	config: BankTransferConfig,
	variableSymbol: string,
): BankTransferDetails | null {
	const accountDisplay = formatBankAccount(
		config.accountNumber,
		config.bankCode,
	);
	const iban = (config.iban || "").replace(/\s+/g, "").toUpperCase();
	const amount = normalizePaymentAmount(config.amount || "");
	const currency = sanitizeValue(config.currency || "CZK").toUpperCase();
	const message = sanitizeValue(config.message || "Kompletni lowcost pruvodce");

	if (!accountDisplay && !iban) return null;

	// The QR code needs an IBAN. When only the domestic number is configured,
	// the IBAN is derived from it, so the code still appears.
	const payableIban =
		iban || czechIban(config.accountNumber, config.bankCode);

	const spaydParts = ["SPD*1.0"];
	if (payableIban) spaydParts.push(`ACC:${payableIban}`);
	if (amount) spaydParts.push(`AM:${amount}`);
	if (currency) spaydParts.push(`CC:${currency}`);
	if (message) spaydParts.push(`MSG:${message}`);
	if (variableSymbol) spaydParts.push(`X-VS:${variableSymbol}`);

	return {
		accountDisplay,
		iban,
		bic: (config.bic || "").trim().toUpperCase(),
		accountName: (config.accountName || "").trim(),
		amount,
		currency,
		message,
		variableSymbol,
		contactEmail: (config.contactEmail || "").trim(),
		spaydPayload: payableIban ? spaydParts.join("*") : "",
	};
}
