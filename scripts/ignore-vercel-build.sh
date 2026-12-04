#!/usr/bin/env bash

# Vercel skips a deployment when the ignore command exits successfully.
if [[ "${VERCEL_ENV:-}" == preview && "${VERCEL_GIT_PROVIDER:-}" == github && -z "${VERCEL_GIT_PULL_REQUEST_ID:-}" ]]; then
  echo "Skipping a GitHub preview without an open pull request."
  exit 0
fi

exit 1
