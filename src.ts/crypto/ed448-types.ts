import type { Buffer } from "../platform/buffer.js";

/**
 *  The Ed448 operations used by Core signing, with bcrypto's interface.
 *
 *  Inputs are any ``Uint8Array`` (a ``Buffer`` is one) and are never
 *  modified. Results are ``Buffer``, as bcrypto returned them, because the
 *  backend is reachable as ``Ed448Goldilock._channel``.
 */
export interface Ed448Backend {
	privateKeyGenerate(): Buffer;
	publicKeyCreate(key: Uint8Array): Buffer;
	publicKeyFromScalar(scalar: Uint8Array): Buffer;
	publicKeyVerify(key: Uint8Array): boolean;
	publicKeyConvert(key: Uint8Array): Buffer;
	publicKeyCombine(keys: Uint8Array[]): Buffer;
	sign(message: Uint8Array, key: Uint8Array): Buffer;
	signWithScalar(
		message: Uint8Array,
		scalar: Uint8Array,
		prefix: Uint8Array,
	): Buffer;
	verify(
		message: Uint8Array,
		signature: Uint8Array,
		publicKey: Uint8Array,
	): boolean;
	derive(publicKey: Uint8Array, key: Uint8Array): Buffer;
	deriveWithScalar(publicKey: Uint8Array, scalar: Uint8Array): Buffer;
}
