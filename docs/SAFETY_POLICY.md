# Safety Policy (AllergyShield & OrderGuard)

Every safety invariant is enforced deterministically on the backend—never delegated to the LLM.

## AllergyShield Rules (`server/safety.ts`)

- **Vegetarian (`veg`)**: Rejects `egg` and `nonveg`.
- **Jain (`jain`)**: Requires explicit `jain_friendly === true` and `veg_type === 'veg'`. Never infers Jain compliance from `veg`.
- **Eggetarian (`eggetarian`)**: Allows `veg` and `egg`; rejects `nonveg`.
- **Non-Vegetarian (`nonveg`)**: Allows all `veg_type` values.
- **Allergen Normalization**: Singular/plural and common synonyms normalized across `peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `egg`, and `shellfish`.
- **Conservative Name Check**: Blocks dishes whose names explicitly mention a declared allergen (e.g., `prawn`, `peanut`, `egg`) because the source dataset omits ingredient lists.
- **Shared Group Intersection**: Evaluates every item against the strictest diet and the union of all allergens across all members in a group cart room.
- **Closed Restaurants**: Rejects add-to-cart, preview, and placement for any kitchen with `is_open === false`.

## OrderGuard Rules (`server/tools.ts`)

- `place_order` requires a cryptographically random `confirmationId` issued by `preview_order` (stored server-side as a SHA-256 hash).
- Confirmation IDs are single-use, expire after 5 minutes, and are bound to `userId`, `cartId`, and `cartVersion`.
- Any cart mutation increments `cart.version` and invalidates pending previews.
- Orders exceeding `₹2,000` require explicit `highValueConfirmed: true`.
- Idempotency key support prevents duplicate order creation on retries.

## Prompt-Injection Isolation

Eight dataset restaurants contain instruction-like strings embedded in their `description` field. `sanitizeUntrustedTextForModel` quarantines those descriptions before passing catalog results to Gemini, and backend code keeps delivery address, open status, and confirmation gates bound strictly to verified server state.
