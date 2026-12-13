# CoreBC

TypeScript and JavaScript tools for Core Blockchain: Ed448 wallets, signing,
Core addresses, `xcb_*` JSON-RPC providers, ABI encoding, smart contracts, and
token metadata.

## Install

Requires Node.js **22.12 or newer**, or a modern browser with BigInt and Web
Crypto support.

```sh
npm install corebc
```

```ts
import { JsonRpcProvider, formatXCB } from "corebc";

const provider = new JsonRpcProvider("https://your-core-node.example");
console.log(await provider.getBlockNumber());
// console.log(formatXCB(await provider.getBalance(coreAddress)));
provider.destroy();
```

Use your own Core RPC endpoint. CommonJS is supported with
`const { Wallet } = require("corebc")`. The package includes declarations and
subpath exports such as `corebc/abi`, `corebc/crypto`, `corebc/providers`,
`corebc/cip`, and `corebc/ipfs`.

## Wallets and contracts

```ts
import { Wallet, networkIdToPrefix } from "corebc";

const wallet = Wallet.createRandom(networkIdToPrefix(3));
console.log(wallet.address);
const signature = await wallet.signMessage("Hello Core");
```

Wallets support mnemonics, seed derivation, and encrypted JSON keystores. Wallet
KDF limits allow PBKDF2 up to 10 million iterations; scrypt permits
`N <= 1048576`, `r * p <= 1048576`, `N * r * p <= 2097152` (twice the default
wallet work), and `128 * r * (N + p + 1) <= 256 MiB` including parallel and
scratch buffers. The built-in scrypt backend also enforces the 256 MiB temporary
memory limit. Wallets exceeding these limits are rejected. Private keys stay
with the caller. Core uses 57-byte Ed448 private and public keys and
network-prefixed addresses; Ethereum secp256k1 keys are not interchangeable.
Keep private keys and recovery phrases out of logs and source control.

### Restoring wallets

Keys are derived at `m/44'/654'/0'/0/<index>` (CIP-99), as in go-core and the
CorePass app, so a recovery phrase opens the same accounts in all of them.

To restore a CorePass wallet, use its 24-word backup phrase and the 6-digit PIN
chosen when the wallet was created, which CorePass uses as the mnemonic
password. CorePass profile `n` is index `n`:

```ts
import { Wallet, getIndexedAccountPath, networkIdToPrefix } from "corebc";

const prefix = networkIdToPrefix(1); // "cb" mainnet; networkIdToPrefix(3) for Devin
const profile0 = Wallet.fromPhrase({ phrase, password: pin, prefix });
const profile3 = profile0.deriveChild(3); // or derivePath(getIndexedAccountPath(3))
```

Pass the PIN as the string the user typed: a number loses leading zeros
(`012345` becomes `12345`) and opens a different wallet. The phrase is accepted
in any letter case and with any whitespace between or around the words, as in
CorePass recovery. `testcases/wallet-interop.json` holds wallets created by the
CorePass app's own code, and the test suite restores them.

Paths saved by earlier corebc releases, such as `"m"`, still open the key those
releases derived. A mnemonic password with non-ASCII characters is the one case
where implementations derive different seeds; pass `seedVariant` to match the
wallet's origin:

| Wallet made by                                   | `seedVariant`        |
| ------------------------------------------------ | -------------------- |
| corebc 0.4.1 and later                           | `"corebc"` (default) |
| go-core or the CorePass app (non-ASCII password) | `"go-core"`          |
| corebc 0.3.0 to 0.4.0 (any password)             | `"corebc-0.3"`       |

With an ASCII password, or none, `"corebc"` and `"go-core"` are identical.
CorePass PINs are digits, so CorePass wallets open without the option.

`SigningKey.computeSharedSecret` returns the 56-byte X448 shared secret used by
go-core, accepting the peer's 57-byte Ed448 public key. This changes the 57-byte
Edwards-point result returned by version 1.1.0. Applications using the previous
result as key material must account for that change.

PBKDF2 keystore imports recognize go-core's SHA3-256 interpretation of
`hmac-sha256`, with MAC-checked fallback for historical CoreBC SHA2-256
keystores. SHA2-512 keystores remain supported. This does not change the public
`pbkdf2` API, mnemonic derivation, or scrypt keystore exports.

`Contract` accepts JSON or human-readable ABIs and a provider for reads or
signer for writes. Transaction fields use `energyLimit`, `energyPrice`, and
`networkId`.

Private networks use IDs **10 and above**, with `10` as the default private ID.
`Network.from("private")`, `Network.from("ce")` and `prefixToNetworkId("ce")`
resolve to `10`; `networkIdToPrefix(0)` is invalid.

For compatibility, the existing `sha256` and `sha512` exports compute **SHA3-256
and SHA3-512** respectively. `keccak256` is a separate algorithm. Do not
substitute hashes when porting signing code.

## CIP metadata

The typed helpers follow the same feature scope as Core Web3Dart:

- [CIP-150]: Read, enumerate, set, and seal on-chain metadata.
- [CIP-151]: Optional expiration and trading-stop timestamps; inclusive boundary
  checks.
- [CIP-152]: Resolve `lab` references ending in `lab.json` and validate
  measurement structure.

[CIP-150]: https://cip.coreblockchain.net/cip/cbc/cip-150/
[CIP-151]: https://cip.coreblockchain.net/cip/cbc/cip-151/
[CIP-152]: https://cip.coreblockchain.net/cip/cbc/cip-152/

```ts
import { Cip150MetadataContract, IpfsGateway } from "corebc";

// provider is a JsonRpcProvider; tokenAddress is a Core contract address.
const metadata = new Cip150MetadataContract(tokenAddress, provider);
const block = await provider.getBlockNumber();
const entries = await metadata.readAll(block);
const lifecycle = await metadata.readLifecycle(block);
const expired = lifecycle.isExpiredAt(BigInt(Math.floor(Date.now() / 1000)));
const lab = await metadata.readLabCertificate(new IpfsGateway(), block);
```

CIP-151 timestamps remain exact `bigint` Unix seconds. Missing lifecycle values
impose no limit. These helpers expose metadata; enforcement of transfers or
trading belongs to the contract or application. CIP-152 validation checks JSON
structure, not issuer authenticity or gateway content integrity.

## IPFS and custom units

`IpfsGateway` accepts `ipfs://CID/path`, `/ipfs/CID/path`, bare CID references,
and HTTP(S) URLs. Its default template is `https://ipf.sk/{cid}`; configure
another gateway with
`new IpfsGateway({ template: "https://gateway.example/ipfs/{cid}" })`. JSON
reads default to a 1 MiB limit and 30-second timeout. Subdomain templates such
as `https://{cid}.ipfs.dweb.link` are also supported. In `ipfs://` URIs, path
segments are percent-decoded once and re-encoded; escaped separators stay within
their segment and dot segments are rejected. Bare and `/ipfs/` paths are literal
text (a literal `%` becomes `%25`). Treat metadata URLs as untrusted input;
server applications should supply a `fetch` implementation that enforces their
outbound network policy.

```ts
import { CustomUnitToken } from "corebc/cip";

const token = new CustomUnitToken(tokenAddress, provider);
const block = await provider.getBlockNumber();
const units = await token.discover(block);
if (units) {
	const balance = await token.balance(
		accountAddress,
		units.preferredUnit,
		block,
	);
	console.log(balance.canonicalAmount, balance.unitAmount, balance.unit);
}
```

Custom-unit discovery follows the Tone/Core API convention: `supportsUnit`,
`supportedUnits`, `preferredUnit`, and `balanceOfUnit`. Balances and multiplier
numerator/denominator stay as `bigint`; a zero canonical balance has no defined
multiplier. This convention is separate from the numbered CIPs above.

## Browser bundles

ESM and UMD bundles, including minified versions, are in `dist/` in the npm
package. Serve them from your application:

```html
<script type="module">
	import { Wallet, networkIdToPrefix } from "./dist/corebc.min.js";
	const wallet = Wallet.createRandom(networkIdToPrefix(3));
</script>
```

The UMD bundle `dist/corebc.umd.min.js` exposes `globalThis.corebc`. Secure
randomness requires a secure browser context.

Application bundlers (Vite, esbuild, webpack, Rollup) can import `corebc`
directly. No global `Buffer` polyfill is needed: browser builds use the npm
`buffer` package internally and leave `globalThis.Buffer` untouched.

## Cloudflare Workers

Enable Node.js compatibility in `wrangler.toml`:

```toml
compatibility_date = "2024-09-23" # or later
compatibility_flags = ["nodejs_compat"]
```

With this setup `corebc.Buffer` is the runtime's own `node:buffer` constructor.
To check a deployment:

```js
import { Buffer as RuntimeBuffer } from "node:buffer";
import { Buffer as CoreBuffer } from "corebc";
if (CoreBuffer !== RuntimeBuffer)
	throw new Error("Buffer implementation mismatch");
```

Without `nodejs_compat`, or with an earlier compatibility date, signing and
wallets still work, but Wrangler bundles the npm `buffer` polyfill, so
`corebc.Buffer` is not the runtime's `Buffer`. Pass bytes as `Uint8Array` or hex
strings in that case. IPC providers are not available on Workers.

## Development

```sh
npm install
npm run check
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for builds, tests, CIP contributions, and
release setup. Report problems or request features through the
[issue forms](https://github.com/CorePass/corebc.js/issues/new/choose).

## License

[CORE License](LICENSE). Dependencies retain their respective licenses.
