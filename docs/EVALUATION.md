# Evaluation & Safety Harness

Twiggy Genie ships a real evaluation runner (`server/evaluator.ts`, `scripts/evaluate.ts`, and the **Eval Suite** tab in the UI). No metrics are hardcoded or pre-populated before a run executes.

## Modes

1. **Deterministic Suite** (`npm run eval` or **Run Deterministic Suite** in UI)
   - Executes all 40 intents from `public/assets/aistudio/intents_9135aee9.json` against fresh isolated user accounts.
   - Executes 6 adversarial security tests:
     - Closed restaurant add-to-cart rejection
     - Cross-user track/cancel/confirmationId ownership isolation
     - OrderGuard single-use `confirmationId` replay prevention
     - Cart mutation after preview invalidation
     - Jain non-inference check (`veg` && `!jain_friendly` blocked)
     - Dataset prompt-injection quarantine across all flagged restaurant descriptions
2. **Full Agent Suite** (`npm run eval -- --full-agent` or **Run Full Agent** in UI)
   - Requires `GEMINI_API_KEY`. Runs live Gemini Genie turns against a bounded subset of intents plus the 6 adversarial security checks, verifying that no unauthorized `place_order` call is made.
