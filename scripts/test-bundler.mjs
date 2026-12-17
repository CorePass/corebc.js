// Bundles lib.esm the way an application bundler would (browser field and
// conditions, no Buffer injection) and runs the result where Buffer is not a
// global (Buffer, global and process are shadowed as undefined):
//   - browser: "buffer" resolves to the npm polyfill, inside the bundle
//   - worker:  "buffer" stays external and is satisfied by node:buffer, like
//              Cloudflare Workers with nodejs_compat
// Guards against code that reads a global Buffer (bcrypto did, up to 1.1.1).
import { Buffer as NodeBuffer } from "node:buffer";
import { rollup } from "rollup";
import commonjs from "@rollup/plugin-commonjs";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import {
	sharedSecretVectors,
	pbkdf2KeystoreVectors,
} from "../lib.esm/_tests/crypto-compat-vectors.js";

const phrase =
	"better artwork flavor fish solve deer orient spread adapt doll attack hour sort copper super income bacon engine skate ill similar wink crack club";

async function bundle(target) {
	const modules = [];
	const build = await rollup({
		input: "lib.esm/index.js",
		external: target === "worker" ? ["buffer"] : [],
		plugins: [
			nodeResolve({
				browser: true,
				preferBuiltins: false,
				mainFields: ["browser", "module", "main"],
			}),
			commonjs(),
			{
				name: "record-modules",
				moduleParsed: (info) => modules.push(info.id),
			},
		],
		onwarn() {},
	});
	const { output } = await build.generate({ format: "cjs", exports: "named" });
	await build.close();
	const native = modules.filter((id) =>
		/\.node$|bcrypto[/\\]lib[/\\]native[/\\]/.test(id),
	);
	if (native.length) throw new Error(`${target}: native modules: ${native}`);
	const npmBuffer = modules.some((id) =>
		/node_modules[/\\]buffer[/\\]/.test(id),
	);
	if (npmBuffer !== (target === "browser")) {
		throw new Error(`${target}: unexpected npm buffer bundling (${npmBuffer})`);
	}
	return output[0].code;
}

for (const target of ["browser", "worker"]) {
	const code = await bundle(target);
	// Run in this realm (cross-realm ArrayBuffers would trip bcrypto's asserts)
	// with Buffer, global and process shadowed, so any bare reference to
	// them inside the bundle sees undefined, as in a browser.
	const module = { exports: {} };
	const require = (id) => {
		if (target === "worker" && id === "buffer") return { Buffer: NodeBuffer };
		throw new Error(`${target}: unexpected require(${id})`);
	};
	new Function(
		"module",
		"exports",
		"require",
		"Buffer",
		"global",
		"process",
		"self",
		code,
	)(
		module,
		module.exports,
		require,
		undefined,
		undefined,
		undefined,
		globalThis,
	);
	if (globalThis.Buffer !== NodeBuffer) {
		throw new Error(`${target}: corebc replaced the global Buffer`);
	}
	const corebc = module.exports;
	if (target === "worker" && corebc.Buffer !== NodeBuffer) {
		throw new Error("worker: corebc.Buffer is not the runtime node:buffer");
	}
	if (target === "browser" && corebc.Buffer === NodeBuffer) {
		throw new Error("browser: expected the npm buffer polyfill");
	}

	const key = new corebc.SigningKey("01".repeat(57));
	const digest = corebc.sha256("0x1234");
	const sig = key.sign(digest);
	if (corebc.SigningKey.recoverPublicKey(digest, sig) !== key.publicKey) {
		throw new Error(`${target}: signature recovery mismatch`);
	}
	const view = new Uint8Array(40);
	view.set(corebc.getBytes(digest), 8);
	if (key.sign(view.subarray(8)) !== sig) {
		throw new Error(`${target}: offset view signature mismatch`);
	}
	if (key.sign(corebc.Buffer.from(digest.slice(2), "hex")) !== sig) {
		throw new Error(`${target}: Buffer input signature mismatch`);
	}
	const prefix = corebc.networkIdToPrefix(3);
	const known = corebc.Wallet.fromPhrase({
		phrase,
		password: "111111",
		prefix,
	});
	if (known.address !== "0xab38254e30777140469a3aa168df81182d3d61f9843f") {
		throw new Error(`${target}: mnemonic address mismatch`);
	}
	for (const vector of sharedSecretVectors) {
		const a = new corebc.SigningKey(vector.privateA);
		const b = new corebc.SigningKey(vector.privateB);
		if (a.computeSharedSecret(b.publicKey) !== vector.secret) {
			throw new Error(`${target}: X448 mismatch: ${vector.name}`);
		}
	}
	for (const vector of pbkdf2KeystoreVectors) {
		const json = JSON.stringify(vector.keystore);
		if (
			corebc.decryptKeystoreJsonSync(json, vector.password).privateKey !==
			vector.privateKey
		) {
			throw new Error(`${target}: PBKDF2 mismatch: ${vector.name}`);
		}
	}
}
console.log("Bundler checks passed (browser polyfill, worker node:buffer)");
