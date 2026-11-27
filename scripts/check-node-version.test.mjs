import assert from "node:assert/strict";
import test from "node:test";
import { assertSecureNodeVersion } from "./check-node-version.mjs";

test("server and desktop packaging reject unpatched Node runtimes", () => {
  for (const version of ["20.20.0", "22.23.3", "24.20.0", "24.22.0", "26.12.0", "24.22.1-rc.1"]) {
    assert.throws(() => assertSecureNodeVersion(version), /missing security fixes/);
  }
  for (const version of ["22.23.4", "22.24.0", "24.22.1", "24.23.0", "26.12.1"]) {
    assert.doesNotThrow(() => assertSecureNodeVersion(version));
  }
});
