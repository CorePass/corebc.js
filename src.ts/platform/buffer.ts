/**
 *  The one place corebc obtains ``Buffer``; every module that needs it, and
 *  the root ``Buffer`` export, imports it from here.
 *
 *  The bare ``"buffer"`` specifier resolves to each runtime's own Buffer:
 *
 *  - Node.js: the built-in, the same constructor as ``node:buffer``.
 *  - Cloudflare Workers with ``nodejs_compat`` (compatibility date
 *    2024-09-23 or later): Wrangler maps it to the runtime's ``node:buffer``
 *    and keeps it out of the bundle. Without ``nodejs_compat`` it bundles the
 *    npm ``buffer`` package instead, which still works.
 *  - Browsers: bundlers resolve it to the npm ``buffer`` package (a
 *    dependency), and the browser builds in ``dist/`` include it.
 *
 *  It is deliberately not ``"node:buffer"``, which browser bundlers and
 *  Workers without ``nodejs_compat`` cannot resolve, and it has no
 *  ``browser`` field remapping, because Wrangler applies that field to
 *  Worker bundles too and would swap in the npm package there.
 *
 *  corebc never reads or assigns ``globalThis.Buffer``, and never uses
 *  ``instanceof Buffer`` to accept bytes: every byte input is ``BytesLike``.
 */
export { Buffer } from "buffer";
