#!/usr/bin/env bash
set -eu

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/ignore-vercel-build.sh"

assert_result() {
  local label="$1" expected="$2" actual=0
  shift 2
  env -u VERCEL_ENV -u VERCEL_GIT_PROVIDER -u VERCEL_GIT_PULL_REQUEST_ID \
    "$@" bash "$script" >/dev/null || actual=$?
  if [[ "$actual" != "$expected" ]]; then
    echo "$label: expected exit $expected, got $actual" >&2
    exit 1
  fi
}

assert_result 'GitHub branch without a pull request skips' 0 VERCEL_ENV=preview VERCEL_GIT_PROVIDER=github
assert_result 'Pull request preview builds' 1 VERCEL_ENV=preview VERCEL_GIT_PROVIDER=github VERCEL_GIT_PULL_REQUEST_ID=42
assert_result 'Production builds' 1 VERCEL_ENV=production VERCEL_GIT_PROVIDER=github
assert_result 'Manual preview builds' 1 VERCEL_ENV=preview
assert_result 'Unknown environment builds' 1 VERCEL_GIT_PROVIDER=github

echo "Vercel ignore behavior passed (5 cases)."
