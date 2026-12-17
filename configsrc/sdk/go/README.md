# ConfigSrc Go SDK (experimental)

Read-only Go implementation of the ConfigSrc core at feature level **C0**: manifest
parsing, path rules, expansion (`ExpandManifest`) and discovery (`ResolveConfigSource`).
It writes nothing, performs no network access and never executes referenced artifacts.

Status: **experimental, unpublished**. Validated against the shared conformance corpus
(`../../conformance`), which the JavaScript reference and the Rust SDK also pass.

```sh
go test ./...        # conformance corpus + example
```

See [`../../docs/sdk.md`](../../docs/sdk.md) for the API contract shared by all SDKs and
guidance for tool and language-server integration.
