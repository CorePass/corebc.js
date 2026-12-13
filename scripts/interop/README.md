# Wallet interop vectors

`testcases/wallet-interop.json` pins the keys other Core implementations derive
from a recovery phrase, so a corebc change that would stop a wallet from opening
fails `test-wallet-interop.ts`. Regenerate a section only from the
implementation it names, never from corebc itself.

| Section                    | Source                                                                                      | Command                                                |
| -------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `goCore`                   | go-core's modules: go-bip39 `NewSeed` and core-coin/ed448 CIP-99 derivation                 | `cd go-core && go run . cases.json`                    |
| `corePass`                 | the CorePass app's derivation (`flutter_bip39`, `core_web3dart`) for given phrases and PINs | `cd corepass && dart run bin/vectors.dart cases.json`  |
| `corePassWallets`          | wallets created end to end the way the app creates them                                     | `cd corepass && dart run bin/corepass_wallets.dart 12` |
| `corebcLegacy`, `corebc03` | the published corebc 1.1.1 and 0.4.0 packages from npm                                      | see `corebc-releases.mjs`                              |

`cases.json` is a list of `{ "phrase", "password", "indices" }`; indices of
`2147483648` and above are hardened. Each program prints JSON to stdout.

The CorePass packages are private (`ssh.git.energy`), pinned to the revisions
the app resolves. `flutter_bip39` and `flutter_ed448` declare `sdk: <3.0.0`; run
with a Dart 2.19 SDK, or with local copies of the two packages whose
`environment.sdk` upper bound is raised to `<4.0.0` (`dependency_overrides` with
`path:`), which changes no code.

The Go module pins the versions go-core's `go.mod` requires.
