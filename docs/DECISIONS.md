# Decisions log

Choices made where the spec was silent, contradictory or impossible as written.

1. **Test command.** Node 22 treats `node --test tests/` as a single module path and fails. `npm test` runs `node --test "tests/**/*.test.js"` instead (same suite, `tests/smoke.js` excluded as it is a script).
