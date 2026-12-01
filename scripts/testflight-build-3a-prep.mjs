#!/usr/bin/env node
// Retained command alias only. Never build the historical build-3 remote shell.
console.warn('[DEPRECATED] testflight:3a-prep now uses current local-hybrid release checks. Use testflight:prep with an explicit IOS_BUILD_NUMBER.')
await import('./testflight-prep.mjs')
