// The sheet language's version, saved with each sheet's interpreter state. On restore, the worker
// migrates a state from an older version (worker/migrations.ts); a session from a newer version
// can't be read. Bump it, with a migration, for any change that makes a saved state read
// differently or fail: syntax, reserved names, `format` output, what a function body computes.
// Purely additive changes don't need one.
export const LANGUAGE_VERSION = 2;
