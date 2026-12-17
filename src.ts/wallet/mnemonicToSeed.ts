import utf8 from "utf8";

import { pbkdf2Sync } from "../crypto/crypto.js";
import { assertArgument, hexlify } from "../utils/index.js";

/**
 *  Which implementation's mnemonic-to-seed derivation to use. Each is
 *  ``PBKDF2-HMAC-SHA512(phrase, salt, 2048 rounds, 64 bytes)`` over the
 *  phrase's UTF-8 bytes; they differ only in the salt.
 *
 *  - ``"corebc"`` (the default): corebc 0.4.1 through 1.1.2-rc.2. The salt is
 *    ``"mnemonic" + password``, with the password's UTF-8 bytes encoded as
 *    UTF-8 a second time.
 *  - ``"go-core"``: go-core (go-bip39) and the CorePass app. The salt is
 *    ``"mnemonic" + password``, UTF-8 encoded once.
 *  - ``"corebc-0.3"``: corebc 0.3.0 through 0.4.0, whose salt prefix was
 *    ``"mnemonicforthegoldilockkey"``, encoded as ``"corebc"`` does.
 *
 *  ``"corebc"`` and ``"go-core"`` agree for every ASCII password, and for no
 *  password, so they differ only when the password has other characters.
 *  CorePass passwords are numeric PINs, so CorePass wallets open with either.
 *
 *  None of them applies Unicode normalization: the phrase and password are
 *  used exactly as given, as all of those implementations do.
 */
export type MnemonicSeedVariant = "corebc" | "go-core" | "corebc-0.3";

const encoder = new TextEncoder();

function seedSalt(password: string, variant: MnemonicSeedVariant): Uint8Array {
	if (variant === "go-core") {
		return encoder.encode("mnemonic" + password);
	}
	const prefix =
		variant === "corebc-0.3" ? "mnemonicforthegoldilockkey" : "mnemonic";
	// utf8.encode returns the UTF-8 bytes as a binary string (one character
	// per byte, and it throws on a lone surrogate), which those releases then
	// passed on as a string, encoding it as UTF-8 again.
	return encoder.encode(utf8.encode(prefix + password));
}

/**
 *  Returns the 64-byte seed for %%mnemonic%% and %%password%% as unprefixed
 *  lower-case hex. See [[MnemonicSeedVariant]] for %%variant%%.
 */
export function mnemonicToSeed(
	mnemonic: string,
	password?: null | string,
	variant?: null | MnemonicSeedVariant,
): string {
	assertArgument(
		typeof mnemonic === "string",
		"invalid mnemonic",
		"mnemonic",
		"[ REDACTED ]",
	);
	// As every published release did: a missing or falsy password (including
	// 0) is empty, and anything else is concatenated as a string, so a
	// numeric 12345 is "12345". A PIN with leading zeros must be passed as
	// the string the user typed; the number 012345 is 12345, another wallet.
	if (!password) {
		password = "";
	}
	password = String(password);
	if (variant == null) {
		variant = "corebc";
	}
	assertArgument(
		variant === "corebc" || variant === "go-core" || variant === "corebc-0.3",
		"invalid mnemonic seed variant",
		"variant",
		variant,
	);
	const seed = pbkdf2Sync(
		encoder.encode(mnemonic),
		seedSalt(password, variant),
		2048,
		64,
		"sha512",
	);
	return hexlify(seed).substring(2);
}
