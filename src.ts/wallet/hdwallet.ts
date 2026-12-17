/**
 *  Explain HD Wallets..
 *
 *  @_subsection: api/wallet:HD Wallets  [hd-wallets]
 */
import { randomBytes, ripemd160, SigningKey, sha256 } from "../crypto/index.js";
import {
	dataSlice,
	defineProperties,
	getNumber,
	hexlify,
	assertPrivate,
	assertArgument,
} from "../utils/index.js";
import { LangEn } from "../wordlists/lang-en.js";

import { BaseWallet } from "./base-wallet.js";
import { Mnemonic } from "./mnemonic.js";
import {
	encryptKeystoreJson,
	encryptKeystoreJsonSync,
} from "./json-keystore.js";

import type { ProgressCallback } from "../crypto/index.js";
import type { Provider } from "../providers/index.js";
import type { BytesLike, Numeric } from "../utils/index.js";
import type { Wordlist } from "../wordlists/index.js";

import type { KeystoreAccount } from "./json-keystore.js";
import { Ed448Goldilock } from "../crypto/crypto.js";
import { mnemonicToSeed } from "./mnemonicToSeed.js";
import type { MnemonicSeedVariant } from "./mnemonicToSeed.js";
// import { arrayify,
//     //  hexDataSlice
//      } from "../utils/data.js";

// function sha512Hash(password: BytesLike, salt: BytesLike): Uint8Array {
//     const p = getBytes(password);
//     const s = getBytes(salt);
//     return getBytes(pbkdf2(p, s, 2048, 57, "sha512"));
// }

/**
 *  The default derivation path for Core HD Nodes.
 *  (i.e. ``"m/44'/654'/0'/0/0"``)
 */
export const defaultPath: string = "m/44'/654'/0'/0/0";

/**
 *  The BIP-44 prefix baked into the Ed448 derivation primitive, using Core's
 *  coin type (654), as in go-core (core-coin/ed448) and the CorePass app.
 *  Only the trailing index is variable.
 */
const CorePathPrefix = "m/44'/654'/0'/0";

/**
 *  Returns %%seed%% as bare lower-case hex, the form the Ed448 key
 *  derivation expects.
 *
 *  The derivation decodes the seed with `Buffer.from(seed, "hex")`, and
 *  Node's hex decoder stops at the first character that is not a hex digit
 *  rather than reporting an error. A "0x" prefix - the convention used for
 *  every other hex value in this library - therefore decodes to an empty
 *  buffer, and every such seed derives the same key. Validating here keeps
 *  unrelated seeds from colliding on one wallet.
 */
function seedToHex(seed: BytesLike): string {
	const value = typeof seed === "string" ? seed.replace(/^0x/i, "") : seed;
	assertArgument(
		typeof value === "string" || value instanceof Uint8Array,
		"seed must be hex or bytes",
		"seed",
		"[ REDACTED ]",
	);
	if (typeof value === "string") {
		assertArgument(
			!/[^0-9a-f]/i.test(value) && value.length % 2 === 0,
			"seed must be a hex string",
			"seed",
			"[ REDACTED ]",
		);
	}
	const size = typeof value === "string" ? value.length / 2 : value.length;
	assertArgument(
		size >= 16 && size <= 64,
		"seed must be between 16 and 64 bytes",
		"seed",
		"[ REDACTED ]",
	);
	return typeof value === "string"
		? value.toLowerCase()
		: hexlify(value).substring(2);
}

// "Bitcoin seed"
// const MasterSecret = new Uint8Array([66, 105, 116, 99, 111, 105, 110, 32, 115, 101, 101, 100]);

const HardenedBit = 0x80000000;

// function addScalar(a: Uint8Array, b: Uint8Array): Uint8Array {
//     b = getBytes(concat([b.slice(0, 53), "0x00000000"]));
//     b[0] &= 0xfc;

//     const c = new Uint8Array(57);
//     let hold = 0;
//     for (let i = 0; i < 57; i++) {
//         hold += a[i] + b[i];
//         c[i] = hold % 256;
//         hold = Math.floor(hold / 256);
//     }
//     return c;
// };

const _guard = {};

// function concatKeyIndexSalt(prefix: number, key: Uint8Array, index: number, salt: Uint8Array): Uint8Array {
//     const ind = new Uint8Array(4);
//     const p = new Uint8Array(1);
//     p[0] = prefix % 256;
//     let j = index;
//     for (let i = 0; i < 4; i++) {
//             ind[i] = j % 256;
//             j = Math.floor(j/256);
//     }
//     const t = concat([p, key, ind]);
//     return sha512Hash(t, salt);
// }

/**
 *  Returns the child index %%path%% derives.
 *
 *  Derivation is anchored to [[CorePathPrefix]], so a path selects only the
 *  final index. Every release up to 1.1.2-rc.2 accepted any path of the form
 *  ``m(/<n>['])*`` and derived each component from the seed directly, so the
 *  key always came from the last component alone (``"m"`` meaning index 0):
 *  ``"m"``, ``"m/0"`` and ``"m/44'/60'/0'/0/0"`` all opened the account that
 *  go-core and CorePass call ``m/44'/654'/0'/0/0``. Paths those releases
 *  stored are still accepted here and resolve to the same key; anything they
 *  refused is still refused.
 */
function indexFromPath(path: string): number {
	assertArgument(
		typeof path === "string",
		"invalid derivation path",
		"path",
		path,
	);
	const components = path.split("/");
	const unsupported = `unsupported derivation path; Core derives ${CorePathPrefix}/<index>`;
	assertArgument(components[0] === "m", unsupported, "path", path);

	let index = 0;
	for (const component of components.slice(1)) {
		const match = component.match(/^([0-9]+)(')?$/);
		assertArgument(match, unsupported, "path", path);
		const value = parseInt(match[1]);
		assertArgument(value < HardenedBit, "invalid account index", "path", path);
		index = match[2] ? HardenedBit + value : value;
	}
	return index;
}

/**
 *  The canonical path of the key at child %%index%%.
 */
function pathForIndex(index: number): string {
	return index >= HardenedBit
		? `${CorePathPrefix}/${index - HardenedBit}'`
		: `${CorePathPrefix}/${index}`;
}

/**
 *  An **HDNodeWallet** is a [[Signer]] backed by the private key derived
 *  from an HD Node using the [[link-bip-32]] stantard.
 *
 *  An HD Node forms a hierarchal structure with each HD Node having a
 *  private key and the ability to derive child HD Nodes, defined by
 *  a path indicating the index of each child.
 */
export class HDNodeWallet extends BaseWallet {
	/**
	 *  The compressed public key.
	 */
	readonly publicKey!: string;
	prefix: string;
	/**
	 *  The fingerprint.
	 *
	 *  A fingerprint allows quick qay to detect parent and child nodes,
	 *  but developers should be prepared to deal with collisions as it
	 *  is only 4 bytes.
	 */
	readonly fingerprint!: string;

	/**
	 *  The parent fingerprint.
	 */
	readonly parentFingerprint!: string;

	/**
	 *  The mnemonic used to create this HD Node, if available.
	 *
	 *  Sources such as extended keys do not encode the mnemonic, in
	 *  which case this will be ``null``.
	 */
	readonly mnemonic!: null | Mnemonic;

	readonly #seed!: string;
	/**
	 *  The derivation path of this wallet.
	 *
	 *  Since extended keys do not provide full path details, this
	 *  may be ``null``, if instantiated from a source that does not
	 *  encode it.
	 */
	readonly path!: null | string;

	/**
	 *  The child index of this wallet. Values over ``2 *\* 31`` indicate
	 *  the node is hardened.
	 */
	readonly index!: number;

	/**
	 *  The depth of this wallet, which is the number of components
	 *  in its path.
	 */
	readonly depth!: number;

	/**
	 *  @private
	 */
	constructor({
		guard,
		seed,
		signingKey,
		parentFingerprint,
		path,
		index,
		depth,
		mnemonic,
		provider,
		prefix,
	}: {
		guard: any;
		seed: string;
		signingKey: SigningKey;
		parentFingerprint: string;
		path: null | string;
		index: number;
		depth: number;
		mnemonic: null | Mnemonic;
		provider: null | Provider;
		prefix: string;
	}) {
		super({
			signingKey,
			prefix,
			provider,
		});
		assertPrivate(guard, _guard, "HDNodeWallet");

		defineProperties<HDNodeWallet>(this, { publicKey: signingKey.publicKey });

		this.prefix = prefix;
		this.#seed = seed;
		const fingerprint = dataSlice(ripemd160(sha256(this.publicKey)), 0, 4);
		defineProperties<HDNodeWallet>(this, {
			parentFingerprint,
			fingerprint,
			path,
			index,
			depth,
		});

		defineProperties<HDNodeWallet>(this, { mnemonic });
	}

	connect(provider: null | Provider): HDNodeWallet {
		return new HDNodeWallet({
			guard: _guard,
			signingKey: this.signingKey,
			parentFingerprint: this.parentFingerprint,
			path: this.path,
			index: this.index,
			depth: this.depth,
			seed: this.#seed,
			mnemonic: this.mnemonic,
			provider,
			prefix: this.prefix,
		});
	}

	#account(): KeystoreAccount {
		const account: KeystoreAccount = {
			address: this.address,
			privateKey: this.privateKey,
		};
		const m = this.mnemonic;
		if (this.path && m && m.wordlist.locale === "en" && m.password === "") {
			account.mnemonic = {
				path: this.path,
				locale: "en",
				entropy: m.entropy,
			};
		}

		return account;
	}

	/**
	 *  Resolves to a [JSON Keystore Wallet](json-wallets) encrypted with
	 *  %%password%%.
	 *
	 *  If %%progressCallback%% is specified, it will receive periodic
	 *  updates as the encryption process progreses.
	 */
	async encrypt(
		password: Uint8Array | string,
		progressCallback?: ProgressCallback,
	): Promise<string> {
		return await encryptKeystoreJson(this.#account(), password, {
			progressCallback,
		});
	}

	/**
	 *  Returns a [JSON Keystore Wallet](json-wallets) encryped with
	 *  %%password%%.
	 *
	 *  It is preferred to use the [async version](encrypt) instead,
	 *  which allows a [[ProgressCallback]] to keep the user informed.
	 *
	 *  This method will block the event loop (freezing all UI) until
	 *  it is complete, which may be a non-trivial duration.
	 */
	encryptSync(password: Uint8Array | string): string {
		return encryptKeystoreJsonSync(this.#account(), password);
	}

	/**
	 *  Returns true if this wallet has a path, providing a Type Guard
	 *  that the path is non-null.
	 */
	hasPath(): this is { path: string } {
		return this.path != null;
	}

	/**
	 *  Return the wallet for the key at ``m/44'/654'/0'/0/<_index>``.
	 *
	 *  This is not a tree walk: the key is a function of the seed and the
	 *  index alone, so the result is a sibling of this node rather than a
	 *  child of it, and calling this repeatedly does not descend.
	 *
	 *  An index of ``2 ** 31`` or more selects the hardened child, as in
	 *  go-core and in earlier releases of this library.
	 */
	deriveChild(_index: number): HDNodeWallet {
		const index = getNumber(_index, "index");
		// The derivation encodes the index in 32 bits, so anything larger
		// would alias onto another key.
		assertArgument(
			index >= 0 && index < 2 * HardenedBit,
			"invalid account index",
			"index",
			_index,
		);

		const newPrivateKey = Ed448Goldilock.HDWalletGenerateKeyFromSeed(
			this.#seed,
			index,
		);
		const newSigningKey = new SigningKey(newPrivateKey);

		const path = pathForIndex(index);

		return new HDNodeWallet({
			guard: _guard,
			signingKey: newSigningKey,
			parentFingerprint: this.parentFingerprint,
			path,
			index,
			seed: this.#seed,
			depth: this.depth,
			mnemonic: this.mnemonic,
			provider: this.provider,
			prefix: this.prefix,
		});
	}

	/**
	 *  Return the HDNode for %%path%%.
	 *
	 *  Keys live at ``m/44'/654'/0'/0/<index>`` (see [[getIndexedAccountPath]]),
	 *  and the returned node is labelled with that path. Paths stored by
	 *  earlier releases, such as ``"m"``, are accepted and resolve to the key
	 *  those releases derived for them.
	 */
	derivePath(path: string): HDNodeWallet {
		return this.deriveChild(indexFromPath(path));
	}

	/**
	 *  The account-0 node for %%_seed%%.
	 *
	 *  There is no node above this one: the primitive derives straight from the
	 *  seed to ``m/44'/654'/0'/0/<index>``, so the intermediate nodes of the
	 *  BIP-44 path are never materialised and the parent fingerprint is unknown.
	 */
	static #fromSeed({
		_seed,
		mnemonic,
		prefix,
	}: {
		_seed: BytesLike;
		mnemonic: null | Mnemonic;
		prefix: string;
	}): HDNodeWallet {
		const seed = seedToHex(_seed);
		const extendetPrivateKey = Ed448Goldilock.HDWalletGenerateKeyFromSeed(
			seed,
			0,
		);
		const signingKey = new SigningKey(extendetPrivateKey);
		return new HDNodeWallet({
			seed,
			guard: _guard,
			signingKey,
			parentFingerprint: "0x00000000",
			path: `${CorePathPrefix}/0`,
			index: 0,
			depth: 5,
			mnemonic,
			provider: null,
			prefix,
		});
	}

	/**
	 *  Creates a new random HDNode.
	 */
	static createRandom(
		prefix: string,
		password?: string,
		path?: string,
		wordlist?: Wordlist,
	): HDNodeWallet {
		if (password == null) {
			password = "";
		}
		if (path == null) {
			path = defaultPath;
		}
		if (wordlist == null) {
			wordlist = LangEn.wordlist();
		}
		const mnemonic = Mnemonic.fromEntropy(randomBytes(32), password, wordlist);
		return HDNodeWallet.#fromSeed({
			_seed: mnemonic.computeSeed(),
			mnemonic,
			prefix,
		}).derivePath(path);
	}

	/**
	 *  Create an HD Node from %%mnemonic%%.
	 */
	static fromMnemonic(
		mnemonic: Mnemonic,
		prefix: string,
		path?: string,
		seedVariant?: MnemonicSeedVariant,
	): HDNodeWallet {
		if (!path) {
			path = defaultPath;
		}
		return HDNodeWallet.#fromSeed({
			_seed: mnemonic.computeSeed(seedVariant),
			mnemonic,
			prefix,
		}).derivePath(path);
	}

	/**
	 *  Returns the seed for %%mnemonic%% and %%password%%, as unprefixed
	 *  lower-case hex. The phrase is used exactly as given; see
	 *  [[MnemonicSeedVariant]] for %%seedVariant%%.
	 */
	static mnemonicToSeed(
		mnemonic: string,
		password?: string,
		seedVariant?: MnemonicSeedVariant,
	): string {
		return mnemonicToSeed(mnemonic, password, seedVariant);
	}

	/**
	 *  Creates an HD Node from a mnemonic %%phrase%%.
	 *
	 *  %%seedVariant%% selects which implementation made the wallet: the
	 *  default, ``"corebc"``, opens wallets made with corebc 0.4.1 and later,
	 *  ``"go-core"`` those made by go-core or the CorePass app with a
	 *  non-ASCII password (with an ASCII password the two agree), and
	 *  ``"corebc-0.3"`` those made with corebc 0.3.0 to 0.4.0. See
	 *  [[MnemonicSeedVariant]].
	 */
	static fromPhrase({
		phrase,
		prefix,
		password,
		path,
		wordlist,
		seedVariant,
	}: {
		phrase: string;
		prefix: string;
		password?: string;
		path?: string;
		wordlist?: Wordlist;
		seedVariant?: MnemonicSeedVariant;
	}): HDNodeWallet {
		if (!password) {
			password = "";
		}
		if (!path) {
			path = defaultPath;
		}
		if (!wordlist) {
			wordlist = LangEn.wordlist();
		}
		const mnemonic = Mnemonic.fromPhrase({ phrase, password, wordlist });
		const _seed = mnemonic.computeSeed(seedVariant);
		return HDNodeWallet.#fromSeed({
			_seed,
			mnemonic,
			prefix,
		}).derivePath(path);
	}

	/**
	 *  Creates an HD Node from a %%seed%%.
	 */
	static fromSeed({
		seed,
		prefix,
		path,
	}: {
		seed: BytesLike;
		prefix: string;
		path?: string;
	}): HDNodeWallet {
		return HDNodeWallet.#fromSeed({
			_seed: seed,
			mnemonic: null,
			prefix,
		}).derivePath(path || defaultPath);
	}
}

/*
export class HDNodeWalletManager {
    #root: HDNodeWallet;

    constructor(phrase: string, password?: null | string, path?: null | string, locale?: null | Wordlist) {
        if (password == null) { password = ""; }
        if (path == null) { path = "m/44'/60'/0'/0"; }
        if (locale == null) { locale = LangEn.wordlist(); }
        this.#root = HDNodeWallet.fromPhrase(phrase, password, path, locale);
    }

    getSigner(index?: number): HDNodeWallet {
        return this.#root.deriveChild((index == null) ? 0: index);
    }
}
*/

/**
 *  Returns the [[link-bip-32]] path for the account at %%index%%.
 *
 *  **Note:** Core derivation fixes the account component at ``0'`` and
 *  only the final index selects a key, so every path this returns derives
 *  the key at ``m/44'/654'/0'/0/0``, as in every earlier release. Use
 *  [[getIndexedAccountPath]] to address separate keys.
 */
export function getAccountPath(_index: Numeric): string {
	const index = getNumber(_index, "index");
	assertArgument(
		index >= 0 && index < HardenedBit,
		"invalid account index",
		"index",
		index,
	);
	return `m/44'/654'/${index}'/0/0`;
}

/**
 *  Returns the path using an alternative pattern for deriving accounts,
 *  at %%index%%.
 *
 *  This derivation path uses the //index// component rather than the
 *  //account// component to derive sequential accounts.
 *
 *  This is the pattern used by wallets like MetaMask.
 */
export function getIndexedAccountPath(_index: Numeric): string {
	const index = getNumber(_index, "index");
	assertArgument(
		index >= 0 && index < HardenedBit,
		"invalid account index",
		"index",
		index,
	);
	return `m/44'/654'/0'/0/${index}`;
}
