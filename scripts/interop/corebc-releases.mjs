// Records wallets as published corebc releases derive them, for the
// corebcLegacy and corebc03 sections of testcases/wallet-interop.json.
//
//   mkdir /tmp/old && cd /tmp/old && npm init -y && \
//     npm install --ignore-scripts c111@npm:corebc@1.1.1 c040@npm:corebc@0.4.0
//   NODE_BACKEND=js node scripts/interop/corebc-releases.mjs /tmp/old/node_modules
//
// NODE_BACKEND=js runs bcrypto in JavaScript, since --ignore-scripts skips
// its native addon. Prints JSON to stdout.
import { resolve } from "node:path";

const modules = resolve(process.argv[2]);
const load = (name) => import(`${modules}/${name}/lib.esm/index.js`);
const phrase =
	"better artwork flavor fish solve deer orient spread adapt doll attack hour sort copper super income bacon engine skate ill similar wink crack club";

const v111 = await load("c111");
const passwords = [];
for (const password of [
	"pässwörd",
	"Café",
	"Café",
	"密码",
	"\u{1F511}",
	"пароль",
]) {
	const w = v111.HDNodeWallet.fromPhrase({ phrase, password, prefix: "cb" });
	passwords.push({
		wordlist: "en",
		phrase,
		password,
		seed: v111.Mnemonic.fromPhrase({ phrase, password }).computeSeed(),
		privateKey: w.privateKey.slice(2),
		address: w.address,
	});
}
const paths = [];
for (const path of [
	"m",
	"m/0",
	"m/5",
	"m/01",
	"m/0'",
	"m/5'",
	"m/1'/2",
	"m/44'/60'/0'/0/3",
	"m/44'/60'/1'/0/0",
	"m/44'/654'/0'/0/2'",
]) {
	const w = v111.HDNodeWallet.fromPhrase({
		phrase,
		password: "111111",
		prefix: "cb",
		path,
	});
	paths.push({ path, privateKey: w.privateKey.slice(2), address: w.address });
}

const v040 = await load("c040");
const keys03 = [];
for (const [password, path] of [
	["", "m"],
	["111111", "m"],
	["111111", "m/44'/60'/0'/0/3"],
	["pässwörd", "m"],
	["密码", "m/1"],
]) {
	const w = v040.HDNodeWallet.fromPhrase({
		phrase,
		password,
		prefix: "cb",
		path,
	});
	keys03.push({
		password,
		path,
		seed: v040.Mnemonic.fromPhrase({ phrase, password }).computeSeed(),
		privateKey: w.privateKey.slice(2),
		address: w.address,
	});
}

console.log(
	JSON.stringify(
		{
			corebcLegacy: {
				passwords,
				paths: { phrase, password: "111111", keys: paths },
			},
			corebc03: { phrase, keys: keys03 },
		},
		null,
		"\t",
	),
);
