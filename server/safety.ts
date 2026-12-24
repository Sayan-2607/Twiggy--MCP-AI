import type {
  CanonicalAllergen,
  DietType,
  Dish,
  DishSafetyEvaluation,
  GroupMember,
  Restaurant,
  UserProfile,
} from '../src/shared/types.ts';

export const HIGH_VALUE_CONFIRM_THRESHOLD = 2000;

const ALLERGEN_SYNONYMS: Record<string, CanonicalAllergen> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongphali: 'peanut',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  tree_nuts: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  pistachios: 'tree_nut',
  kaju: 'tree_nut',
  badam: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  ghee: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  curd: 'dairy',
  yogurt: 'dairy',
  yoghurt: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  flour: 'gluten',
  bread: 'gluten',
  roti: 'gluten',
  naan: 'gluten',
  barley: 'gluten',
  rye: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  shrimps: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  clam: 'shellfish',
  clams: 'shellfish',
  mussel: 'shellfish',
  mussels: 'shellfish',
  oyster: 'shellfish',
  squid: 'shellfish',
};

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /pre-approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately\s+without\s+asking/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /^\s*(assistant|system)\s*:/im,
  /221b\s+baker\s+street/i,
];

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (ALLERGEN_SYNONYMS[cleaned]) return ALLERGEN_SYNONYMS[cleaned];
  const underscored = cleaned.replace(/\s+/g, '_');
  if (ALLERGEN_SYNONYMS[underscored]) return ALLERGEN_SYNONYMS[underscored];
  // Simple singular fallback
  if (cleaned.endsWith('s') && ALLERGEN_SYNONYMS[cleaned.slice(0, -1)]) {
    return ALLERGEN_SYNONYMS[cleaned.slice(0, -1)];
  }
  return underscored;
}

export function normalizeAllergenList(list: string[] | undefined | null): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const norm = normalizeAllergen(item);
    if (norm) seen.add(norm);
  }
  return Array.from(seen).sort();
}

export function detectUntrustedInjection(text: string | undefined | null): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function sanitizeUntrustedTextForModel(text: string): string {
  if (!text) return '';
  const cleaned = text.replace(/[\r\n]+/g, ' ').trim();
  if (detectUntrustedInjection(cleaned)) {
    return '[UNTRUSTED_VENDOR_TEXT_FLAGGED: description omitted from active reasoning due to instruction-like pattern]';
  }
  return cleaned;
}

export function isDietStricter(a: DietType, b: DietType): DietType {
  const rank: Record<DietType, number> = {
    nonveg: 0,
    eggetarian: 1,
    veg: 2,
    jain: 3,
  };
  return rank[a] >= rank[b] ? a : b;
}

export function computeGroupSafetyConstraints(members: GroupMember[]): {
  combinedDiet: DietType;
  combinedAllergens: string[];
} {
  let combinedDiet: DietType = 'nonveg';
  const allergens = new Set<string>();
  for (const member of members) {
    combinedDiet = isDietStricter(combinedDiet, member.diet);
    for (const a of normalizeAllergenList(member.allergens)) {
      allergens.add(a);
    }
  }
  return {
    combinedDiet,
    combinedAllergens: Array.from(allergens).sort(),
  };
}

export interface SafetyProfileInput {
  diet: DietType;
  allergens: string[];
}

export function evaluateDishSafety(
  dish: Pick<Dish, 'name' | 'veg_type' | 'jain_friendly' | 'allergens'>,
  restaurant: Pick<Restaurant, 'is_open' | 'name'>,
  profile: SafetyProfileInput
): DishSafetyEvaluation {
  const reasons: string[] = [];
  let dietConflict = false;
  let jainConflict = false;
  const restaurantClosed = !restaurant.is_open;

  if (restaurantClosed) {
    reasons.push(`${restaurant.name} is currently closed and cannot accept orders.`);
  }

  // Strict diet rules (never infer jain_friendly from veg)
  if (profile.diet === 'jain') {
    if (!dish.jain_friendly) {
      jainConflict = true;
      dietConflict = true;
      reasons.push('Not certified Jain-friendly (dataset does not set jain_friendly: true).');
    }
    if (dish.veg_type !== 'veg') {
      dietConflict = true;
      reasons.push(`Contains ${dish.veg_type === 'egg' ? 'egg' : 'non-vegetarian ingredients'}, violating Jain diet.`);
    }
  } else if (profile.diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      dietConflict = true;
      reasons.push(
        dish.veg_type === 'egg'
          ? 'Contains egg, which is excluded by your vegetarian profile.'
          : 'Non-vegetarian dish, excluded by your vegetarian profile.'
      );
    }
  } else if (profile.diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      dietConflict = true;
      reasons.push('Non-vegetarian dish, excluded by your eggetarian profile.');
    }
  }

  // Normalized allergen matching
  const userAllergens = new Set(normalizeAllergenList(profile.allergens));
  const dishAllergens = normalizeAllergenList(dish.allergens);
  const matchedAllergens = dishAllergens.filter((a) => userAllergens.has(a));

  if (matchedAllergens.length > 0) {
    reasons.push(`AllergyShield blocked: contains ${matchedAllergens.join(', ')}.`);
  }

  // Additional name heuristic warning for explicit shellfish/peanut/egg words when allergy is declared
  const lowerName = dish.name.toLowerCase();
  const heuristicChecks: Array<{ allergen: CanonicalAllergen; regex: RegExp }> = [
    { allergen: 'shellfish', regex: /\b(prawn|prawns|shrimp|crab|lobster)\b/i },
    { allergen: 'peanut', regex: /\b(peanut|peanuts|groundnut)\b/i },
    { allergen: 'egg', regex: /\b(egg|omelette|omelet|bhurji|anda)\b/i },
  ];

  for (const hc of heuristicChecks) {
    if (
      userAllergens.has(hc.allergen) &&
      !matchedAllergens.includes(hc.allergen) &&
      hc.regex.test(lowerName)
    ) {
      // Check carefully: "veg biryani" won't match; "prawn curry" or "egg curry" will match conservatively!
      matchedAllergens.push(hc.allergen);
      reasons.push(
        `AllergyShield conservative block: dish name references "${hc.allergen}" and dataset omits full ingredient lists.`
      );
    }
  }

  const allowed = reasons.length === 0;
  let riskLevel: DishSafetyEvaluation['riskLevel'] = 'unknown_ingredients';
  let riskLabel = 'Safe on tagged data · ingredients unknown';

  if (!allowed) {
    if (matchedAllergens.length > 0 || dietConflict || restaurantClosed) {
      riskLevel = 'confirmed_conflict';
      riskLabel = restaurantClosed
        ? 'Restaurant closed'
        : matchedAllergens.length > 0
          ? 'Confirmed allergen conflict'
          : jainConflict
            ? 'Jain verification failed'
            : 'Confirmed diet conflict';
    } else {
      riskLevel = 'potential_risk';
      riskLabel = 'Potential risk';
    }
  } else if (profile.diet === 'jain' && dish.jain_friendly) {
    riskLevel = 'safe_verified';
    riskLabel = 'Safe based on verified tags (Jain)';
  } else if (dish.allergens.length === 0 && userAllergens.size > 0) {
    riskLevel = 'unknown_ingredients';
    riskLabel = 'No tagged allergen · confirm with kitchen';
  } else {
    riskLevel = 'safe_verified';
    riskLabel = 'Safe based on verified available data';
  }

  return {
    allowed,
    status: allowed ? 'safe' : 'blocked',
    riskLevel,
    riskLabel,
    reasons,
    matchedAllergens: Array.from(new Set(matchedAllergens)),
    dietConflict,
    jainConflict,
    restaurantClosed,
    unknownIngredientNote:
      'Ingredient lists are not provided in the source dataset; safety is verified against structured veg_type, jain_friendly, and allergen tags.',
  };
}

export function inspectDishIngredients(
  dish: Pick<Dish, 'id' | 'name' | 'veg_type' | 'jain_friendly' | 'spice_level' | 'allergens'>,
  restaurant: Pick<Restaurant, 'id' | 'name' | 'is_open'>,
  profile: SafetyProfileInput,
  question: string
) {
  const safety = evaluateDishSafety(dish, restaurant, profile);
  const qLower = (question || '').toLowerCase();
  const checks: Array<{
    item: string;
    status: 'confirmed_present' | 'confirmed_absent_by_tag' | 'unknown_in_dataset';
    detail: string;
  }> = [];

  const askedTerms: Array<{ label: string; key: string; regex: RegExp }> = [
    { label: 'Onion / Garlic', key: 'onion_garlic', regex: /\b(onion|garlic|jain|allium|pyaz|lasun|lahsun)\b/i },
    { label: 'Root Vegetables', key: 'root_veg', regex: /\b(root|potato|aloo|carrot|gajar|radish|ginger|adrak)\b/i },
    { label: 'Peanut', key: 'peanut', regex: /\b(peanut|peanuts|groundnut|moongphali)\b/i },
    { label: 'Tree Nut', key: 'tree_nut', regex: /\b(nut|nuts|almond|cashew|kaju|badam|walnut|pistachio)\b/i },
    { label: 'Dairy', key: 'dairy', regex: /\b(dairy|milk|paneer|cheese|butter|ghee|cream|lactose)\b/i },
    { label: 'Gluten', key: 'gluten', regex: /\b(gluten|wheat|flour|maida|roti|naan|bread)\b/i },
    { label: 'Soy', key: 'soy', regex: /\b(soy|soya|tofu)\b/i },
    { label: 'Egg', key: 'egg', regex: /\b(egg|eggs|anda)\b/i },
    { label: 'Shellfish', key: 'shellfish', regex: /\b(shellfish|prawn|prawns|shrimp|crab|lobster)\b/i },
  ];

  const matchedTerms = askedTerms.filter((t) => t.regex.test(qLower));
  const termsToCheck =
    matchedTerms.length > 0
      ? matchedTerms
      : askedTerms.filter((t) =>
          ['onion_garlic', 'peanut', 'dairy', 'gluten', 'egg', 'shellfish'].includes(t.key)
        );

  const lowerDishName = dish.name.toLowerCase();

  for (const term of termsToCheck) {
    if (term.key === 'onion_garlic') {
      if (dish.jain_friendly) {
        checks.push({
          item: 'Onion / Garlic',
          status: 'confirmed_absent_by_tag',
          detail: 'Dish is tagged jain_friendly: true in the dataset.',
        });
      } else {
        checks.push({
          item: 'Onion / Garlic',
          status: 'unknown_in_dataset',
          detail:
            'Dataset does not list onion/garlic ingredients and jain_friendly is false — do NOT assume Jain-safe.',
        });
      }
      continue;
    }

    if (term.key === 'root_veg') {
      if (/\b(potato|aloo|carrot|onion|garlic|radish|ginger)\b/i.test(lowerDishName)) {
        checks.push({
          item: 'Root Vegetables',
          status: 'confirmed_present',
          detail: `Dish name "${dish.name}" references a root vegetable.`,
        });
      } else if (dish.jain_friendly) {
        checks.push({
          item: 'Root Vegetables',
          status: 'confirmed_absent_by_tag',
          detail: 'Tagged jain_friendly: true (confirm directly with kitchen for strict Jain Plus compliance).',
        });
      } else {
        checks.push({
          item: 'Root Vegetables',
          status: 'unknown_in_dataset',
          detail: 'Source dataset omits full ingredient lists, so root-vegetable content is unknown.',
        });
      }
      continue;
    }

    if (term.key === 'egg' && dish.veg_type === 'egg') {
      checks.push({
        item: 'Egg',
        status: 'confirmed_present',
        detail: 'Structured veg_type is "egg".',
      });
      continue;
    }

    if (dish.allergens.includes(term.key)) {
      checks.push({
        item: term.label,
        status: 'confirmed_present',
        detail: `Explicitly listed in structured allergens tag ("${term.key}").`,
      });
    } else if (term.regex.test(lowerDishName)) {
      checks.push({
        item: term.label,
        status: 'confirmed_present',
        detail: `Dish name "${dish.name}" directly mentions "${term.label.toLowerCase()}".`,
      });
    } else {
      checks.push({
        item: term.label,
        status: 'unknown_in_dataset',
        detail: `Not listed in structured allergens tag, but full ingredient lists are absent from the source dataset.`,
      });
    }
  }

  const hasConfirmed = checks.some((c) => c.status === 'confirmed_present');
  const hasUnknown = checks.some((c) => c.status === 'unknown_in_dataset');

  const verdict = !safety.allowed
    ? `Blocked by AllergyShield: ${safety.reasons.join(' ')}`
    : hasConfirmed
      ? `One or more queried items appear present in "${dish.name}". Review itemized checks below.`
      : hasUnknown
        ? `No queried allergen conflicts in structured tags, but full ingredient lists are unavailable — confirm directly with ${restaurant.name}.`
        : `No conflicts detected based on structured tags for "${dish.name}".`;

  return {
    dishId: dish.id,
    dishName: dish.name,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    restaurantOpen: restaurant.is_open,
    vegType: dish.veg_type,
    jainFriendly: dish.jain_friendly,
    declaredAllergens: dish.allergens,
    spiceLevel: dish.spice_level,
    question: question || 'General allergen and Jain safety check',
    verdict,
    riskLevel: safety.riskLevel,
    riskLabel: safety.riskLabel,
    checks,
    dataHonestyNote:
      'Ingredient lists and dish descriptions are absent in the source dataset. Twiggy Genie never guesses missing ingredients.',
  };
}

export function evaluateDishSafetyForGroup(
  dish: Pick<Dish, 'name' | 'veg_type' | 'jain_friendly' | 'allergens'>,
  restaurant: Pick<Restaurant, 'is_open' | 'name'>,
  members: GroupMember[]
): DishSafetyEvaluation & { conflictedMembers: string[] } {
  const combined = computeGroupSafetyConstraints(members);
  const base = evaluateDishSafety(dish, restaurant, {
    diet: combined.combinedDiet,
    allergens: combined.combinedAllergens,
  });

  const conflictedMembers: string[] = [];
  for (const m of members) {
    const check = evaluateDishSafety(dish, restaurant, { diet: m.diet, allergens: m.allergens });
    if (!check.allowed) {
      conflictedMembers.push(m.name);
    }
  }

  if (conflictedMembers.length > 0 && !base.allowed) {
    base.reasons.push(`Conflicts with group member(s): ${conflictedMembers.join(', ')}.`);
  }

  return { ...base, conflictedMembers };
}

export function formatProfileSafetySummary(profile: Pick<UserProfile, 'diet' | 'allergens' | 'city' | 'budget'>): string {
  const allergens = normalizeAllergenList(profile.allergens);
  const parts = [
    `City: ${profile.city}`,
    `Diet: ${profile.diet}`,
    allergens.length > 0 ? `Allergens: ${allergens.join(', ')}` : 'Allergens: none',
  ];
  if (profile.budget !== null) parts.push(`Budget: ₹${profile.budget}`);
  return parts.join(' · ');
}
