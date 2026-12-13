#!/bin/sh
# natel-session's checks, run from session/. The analysers are fetched at
# pinned versions with `go run`, so they never become a module dependency
# of natel-session (ADR 032). govulncheck checks the standard library of the
# Go running it: CI runs this in the image the Dockerfile builds with, and
# sets GOVULNCHECK=false outside a release (ADR 073).
set -eu
unformatted=$(gofmt -l .)
if [ -n "$unformatted" ]; then
  echo "Not formatted with gofmt:" >&2
  echo "$unformatted" >&2
  exit 1
fi
go vet ./...
go run honnef.co/go/tools/cmd/staticcheck@v0.8.2 ./...
[ "${GOVULNCHECK:-true}" = false ] || go run golang.org/x/vuln/cmd/govulncheck@v1.10.0 ./...
go test ./...
