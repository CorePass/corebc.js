/**
 *  Wallet recovery across implementations.
 *
 *  A phrase has to open the same keys here as in every other Core wallet,
 *  and as in every earlier release of this library, or funds look lost.
 *  testcases/wallet-interop.json holds vectors produced by those
 *  implementations themselves (see its _comment):
 *
 *    - goCore: go-core's go-bip39 seed and core-coin/ed448 (CIP-99)
 *      derivation, including hardened indices and non-ASCII passwords;
 *    - corePass: the CorePass app's own Dart derivation, PIN as password;
 *    - corebcLegacy: the published corebc 1.1.1 package, for non-ASCII
 *      passwords and the derivation paths it accepted;
 *    - corebc03: the published corebc 0.3.0 to 0.4.0 packages.
 *
 *  go-core, CorePass and corebc 0.4.1 onwards agree on every phrase with an
 *  ASCII password. For a non-ASCII password corebc has always encoded the
 *  password differently, so the default keeps corebc's derivation and
 *  ``seedVariant: "go-core"`` selects go-core's and CorePass's; corebc 0.3.0
 *  to 0.4.0 used another salt, selected with ``"corebc-0.3"``.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
	HDNodeWallet,
	Mnemonic,
	SigningKey,
	Wallet,
	getAccountPath,
	getIndexedAccountPath,
	wordlists,
} from "../index.js";

const vectors = JSON.parse(
	readFileSync(resolve(process.cwd(), "testcases/wallet-interop.json"), "utf8"),
);

const HardenedBit = 0x80000000;
const hex = (value: string) => value.replace(/^0x/, "").toLowerCase();
const pathFor = (index: number) =>
	index >= HardenedBit
		? `m/44'/654'/0'/0/${index - HardenedBit}'`
		: `m/44'/654'/0'/0/${index}`;
const isAscii = (value: string) => /^[\x00-\x7f]*$/.test(value);

describe("Wallet interop: go-core (go-bip39 + core-coin/ed448)", function () {
	this.timeout(120000);

	for (const v of vectors.goCore) {
		const wordlist = v.wordlist ? wordlists[v.wordlist] : undefined;
		const label = `${v.wordlist || "en"} ${v.phrase.split(" ").length} words, password ${JSON.stringify(v.password)}`;

		it(`opens every key: ${label}`, () => {
			const mnemonic = Mnemonic.fromPhrase({
				phrase: v.phrase,
				password: v.password,
				wordlist,
			});
			assert.equal(mnemonic.computeSeed("go-core"), v.seed, "seed");
			if (isAscii(v.password)) {
				assert.equal(mnemonic.computeSeed(), v.seed, "default variant");
			}

			for (const key of v.keys) {
				const wallet = HDNodeWallet.fromPhrase({
					phrase: v.phrase,
					password: v.password,
					prefix: "cb",
					path: pathFor(key.index),
					wordlist,
					seedVariant: "go-core",
				});
				assert.equal(
					hex(wallet.privateKey),
					key.privateKey,
					`key ${key.index}`,
				);
				assert.equal(
					hex(wallet.publicKey),
					key.publicKey,
					`public ${key.index}`,
				);
				assert.equal(wallet.path, pathFor(key.index));

				const fromSeed = HDNodeWallet.fromSeed({
					seed: v.seed,
					prefix: "cb",
					path: pathFor(key.index),
				});
				assert.equal(fromSeed.privateKey, wallet.privateKey, "fromSeed");
				assert.equal(
					HDNodeWallet.fromSeed({ seed: v.seed, prefix: "cb" }).deriveChild(
						key.index,
					).privateKey,
					wallet.privateKey,
					"deriveChild",
				);
			}
		});
	}
});

describe("Wallet interop: CorePass app", function () {
	this.timeout(120000);

	for (const v of vectors.corePass) {
		it(`opens every account for PIN ${JSON.stringify(v.pin)}`, () => {
			for (const variant of [undefined, "corebc", "go-core"] as const) {
				assert.equal(
					Mnemonic.fromPhrase({
						phrase: v.phrase,
						password: v.pin,
					}).computeSeed(variant),
					v.seed,
					String(variant),
				);
			}
			for (const key of v.keys) {
				for (const prefix of ["cb", "ab"]) {
					const wallet = Wallet.fromPhrase({
						phrase: v.phrase,
						password: v.pin,
						prefix,
					}).deriveChild(key.index);
					assert.equal(hex(wallet.privateKey), key.privateKey);
					assert.equal(hex(wallet.publicKey), key.publicKey);
					assert.equal(
						hex(wallet.address),
						prefix === "cb" ? key.addressCb : key.addressAb,
					);
					assert.equal(
						hex(new Wallet({ key: "0x" + key.privateKey, prefix }).address),
						hex(wallet.address),
						"the raw CorePass key imports to the same address",
					);
				}
			}
		});
	}
});

describe("Wallet interop: restoring wallets the CorePass app created", function () {
	// Each wallet was created by the app's own code: 24 words, a 6-digit
	// PIN as the mnemonic password, profile n at m/44'/654'/0'/0/n.
	this.timeout(120000);

	const networks = [
		["cb", "addressMainnet"],
		["ab", "addressDevin"],
	] as const;

	for (const w of vectors.corePassWallets) {
		it(`restores every profile for PIN ${w.pin}`, () => {
			assert.equal(w.phrase.split(" ").length, 24);
			assert.match(w.pin, /^[0-9]{6}$/);
			assert.equal(
				Mnemonic.fromPhrase({
					phrase: w.phrase,
					password: w.pin,
				}).computeSeed(),
				w.seed,
			);
			for (const [prefix, field] of networks) {
				const root = Wallet.fromPhrase({
					phrase: w.phrase,
					password: w.pin,
					prefix,
				});
				for (const p of w.profiles) {
					for (const wallet of [
						root.deriveChild(p.profileIndex),
						root.derivePath(getIndexedAccountPath(p.profileIndex)),
						HDNodeWallet.fromPhrase({
							phrase: w.phrase,
							password: w.pin,
							prefix,
							path: getIndexedAccountPath(p.profileIndex),
						}),
					]) {
						assert.equal(hex(wallet.privateKey), p.privateKey);
						assert.equal(hex(wallet.publicKey), p.publicKey);
						assert.equal(hex(wallet.address), p[field]);
					}
				}
				assert.equal(hex(root.address), w.profiles[0][field], "profile 0");
			}
		});
	}

	it("restores a phrase typed the way users enter it in CorePass", () => {
		// CorePass recovery lowercases and trims; corebc accepts the same.
		const w = vectors.corePassWallets[0];
		const words = w.phrase.split(" ");
		for (const phrase of [
			w.phrase.toUpperCase(),
			words.map((x: string) => x[0].toUpperCase() + x.slice(1)).join(" "),
			"  " + words.join("  ") + "\n",
			words.join("\n"),
		]) {
			assert.equal(
				hex(
					Wallet.fromPhrase({ phrase, password: w.pin, prefix: "cb" }).address,
				),
				w.profiles[0].addressMainnet,
				JSON.stringify(phrase.slice(0, 12)),
			);
		}
	});

	it("needs the PIN exactly as typed, leading zeros included", () => {
		const w = vectors.corePassWallets.find((x: any) => x.pin === "012345");
		const restore = (password: any) =>
			hex(
				Wallet.fromPhrase({ phrase: w.phrase, password, prefix: "cb" }).address,
			);
		assert.equal(restore("012345"), w.profiles[0].addressMainnet);
		// As in every release, a number is used as its decimal string, so
		// 12345 drops the zero and opens a different wallet.
		assert.notEqual(restore(12345), w.profiles[0].addressMainnet);
		assert.equal(restore(12345), restore("12345"));
		assert.notEqual(
			restore(""),
			w.profiles[0].addressMainnet,
			"the PIN is required",
		);
	});
});

describe("Wallet interop: wallets made with corebc 0.4.1 to 1.1.1", function () {
	this.timeout(120000);

	for (const v of vectors.corebcLegacy.passwords) {
		it(`restores a ${v.wordlist} wallet with password ${JSON.stringify(v.password)}`, () => {
			const wordlist = wordlists[v.wordlist];
			const options = {
				phrase: v.phrase,
				password: v.password,
				prefix: "cb",
				wordlist,
			};
			const mnemonic = Mnemonic.fromPhrase(options);
			assert.equal(mnemonic.computeSeed(), v.seed, "default seed");
			assert.equal(mnemonic.computeSeed("corebc"), v.seed, "explicit corebc");
			assert.equal(
				HDNodeWallet.mnemonicToSeed(mnemonic.phrase, v.password),
				v.seed,
				"HDNodeWallet.mnemonicToSeed",
			);

			for (const wallet of [
				HDNodeWallet.fromPhrase(options),
				HDNodeWallet.fromPhrase({ ...options, path: "m" }),
				HDNodeWallet.fromMnemonic(mnemonic, "cb"),
				HDNodeWallet.fromSeed({ seed: v.seed, prefix: "cb" }),
			]) {
				assert.equal(hex(wallet.privateKey), v.privateKey);
				assert.equal(wallet.address, v.address);
			}
			if (v.wordlist === "en") {
				assert.equal(Wallet.fromPhrase(options).address, v.address);
			}

			// corebc and go-core only part ways on a non-ASCII password.
			assert.notEqual(mnemonic.computeSeed("go-core"), v.seed);
		});
	}

	it("restores the key 1.1.1 derived for every path it accepted", () => {
		const { phrase, password, keys } = vectors.corebcLegacy.paths;
		const root = HDNodeWallet.fromPhrase({ phrase, password, prefix: "cb" });
		for (const key of keys) {
			for (const wallet of [
				HDNodeWallet.fromPhrase({
					phrase,
					password,
					prefix: "cb",
					path: key.path,
				}),
				root.derivePath(key.path),
			]) {
				assert.equal(hex(wallet.privateKey), key.privateKey, key.path);
				assert.equal(wallet.address, key.address, key.path);
				// The node is relabelled with the path that derives it.
				assert.match(wallet.path!, /^m\/44'\/654'\/0'\/0\/[0-9]+'?$/);
				assert.equal(
					root.derivePath(wallet.path!).privateKey,
					wallet.privateKey,
				);
			}
		}
	});

	it("keeps the path helpers resolving to the keys they always did", () => {
		const { phrase, password, keys } = vectors.corebcLegacy.paths;
		const root = HDNodeWallet.fromPhrase({ phrase, password, prefix: "cb" });
		const account0 = keys.find((k: any) => k.path === "m").privateKey;
		// The account component cannot be derived, so 1.1.1 opened account
		// index 0 for every getAccountPath, and so does this release.
		for (const index of [0, 1, 2, 5]) {
			assert.equal(getAccountPath(index), `m/44'/654'/${index}'/0/0`);
			assert.equal(
				hex(root.derivePath(getAccountPath(index)).privateKey),
				account0,
			);
		}
		for (const index of [0, 3]) {
			assert.equal(
				root.derivePath(getIndexedAccountPath(index)).privateKey,
				root.derivePath(`m/44'/60'/0'/0/${index}`).privateKey,
				"the 1.1.1 helper's coin-type-60 spelling",
			);
		}
	});

	it("restores a random wallet from its phrase and the path it reports", () => {
		const wallet = HDNodeWallet.createRandom("cb", "pässwörd");
		const restored = HDNodeWallet.fromPhrase({
			phrase: wallet.mnemonic!.phrase,
			password: "pässwörd",
			prefix: "cb",
			path: wallet.path!,
		});
		assert.equal(restored.privateKey, wallet.privateKey);
		assert.equal(
			new SigningKey(wallet.privateKey).publicKey,
			restored.publicKey,
		);
	});
});

describe("Wallet interop: wallets made with corebc 0.3.0 to 0.4.0", function () {
	this.timeout(120000);

	const { phrase, keys } = vectors.corebc03;
	for (const key of keys) {
		it(`restores password ${JSON.stringify(key.password)} at ${key.path}`, () => {
			const mnemonic = Mnemonic.fromPhrase({ phrase, password: key.password });
			assert.equal(mnemonic.computeSeed("corebc-0.3"), key.seed);
			assert.notEqual(mnemonic.computeSeed(), key.seed);
			assert.equal(
				HDNodeWallet.mnemonicToSeed(phrase, key.password, "corebc-0.3"),
				key.seed,
			);
			for (const wallet of [
				HDNodeWallet.fromPhrase({
					phrase,
					password: key.password,
					prefix: "cb",
					path: key.path,
					seedVariant: "corebc-0.3",
				}),
				HDNodeWallet.fromMnemonic(mnemonic, "cb", key.path, "corebc-0.3"),
				HDNodeWallet.fromSeed({ seed: key.seed, prefix: "cb", path: key.path }),
			]) {
				assert.equal(hex(wallet.privateKey), key.privateKey);
				assert.equal(wallet.address, key.address);
			}
			if (key.path === "m") {
				assert.equal(
					Wallet.fromPhrase({
						phrase,
						password: key.password,
						prefix: "cb",
						seedVariant: "corebc-0.3",
					}).address,
					key.address,
				);
			}
		});
	}
});

describe("Wallet interop: seed variants", () => {
	const phrase = vectors.corePass[0].phrase;

	it("agrees between corebc and go-core for ASCII passwords", () => {
		for (const password of ["", "111111", "Passw0rd! ~`"]) {
			const mnemonic = Mnemonic.fromPhrase({ phrase, password });
			assert.equal(mnemonic.computeSeed("go-core"), mnemonic.computeSeed());
		}
	});

	it("uses the password exactly as given, without normalization", () => {
		const nfc = Mnemonic.fromPhrase({ phrase, password: "Café" });
		const nfd = Mnemonic.fromPhrase({ phrase, password: "Café" });
		for (const variant of ["corebc", "go-core", "corebc-0.3"] as const) {
			assert.notEqual(nfc.computeSeed(variant), nfd.computeSeed(variant));
		}
	});

	it("rejects an unknown variant", () => {
		const mnemonic = Mnemonic.fromPhrase({ phrase });
		for (const variant of ["utf8", "nfkd", "GO-CORE", "corebc-0.4", 1]) {
			assert.throws(
				() => mnemonic.computeSeed(variant as any),
				/invalid mnemonic seed variant/,
			);
		}
	});

	it("rejects a lone surrogate in a corebc password, as corebc always did", () => {
		for (const variant of ["corebc", "corebc-0.3"] as const) {
			assert.throws(() =>
				Mnemonic.fromPhrase({ phrase, password: "\ud800" }).computeSeed(
					variant,
				),
			);
		}
	});
});
