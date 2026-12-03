# Test-only TLS fixtures

These certificates are used only by `tests/auth-config-check.test.mjs` to run real TLS handshakes against a local server. No system or service trusts them, and they protect nothing.

- `test-ca.pem`: a self-signed test CA. Its private key was discarded.
- `server.pem` and `server.key`: a server certificate for `localhost` and `127.0.0.1`, signed by the test CA.
- `other-ca.pem`: an unrelated self-signed CA, used to test chain-verification failures.
