import type {
  BudgetComboDTO,
  DietType,
  FirewallAuditDTO,
  FoodDnaDTO,
  GroupMember,
  WhatIfResultDTO,
} from '../src/shared/types.ts';
import { estimateEta } from './eta.ts';
import {
  evaluateDishSafety,
  evaluateDishSafetyForGroup,
  normalizeAllergenList,
} from './safety.ts';
import { calculateCartTotals, store, type StoredUser } from './store.ts';

function computeTotalsForPrices(prices: number[]) {
  const dummyItems = prices.map((p, idx) => ({
    itemId: `tmp_${idx}`,
    dishId: `tmp_${idx}`,
    restaurantId: 'tmp',
    restaurantName: '',
    dishName: '',
    vegType: 'veg' as const,
    jainFriendly: false,
    spiceLevel: 0,
    allergens: [],
    unitPrice: p,
    prepMinutes: 15,
    quantity: 1,
    lineTotal: p,
    addedByUserId: '',
    addedByName: '',
  }));
  return calculateCartTotals(dummyItems);
}

/**
 * Budget Optimizer: finds highest-value safe single-restaurant meal combos
 * whose FULL server grand total (subtotal + 5% GST + delivery fee + packaging)
 * fits strictly within the target budget.
 */
export function optimizeBudgetMeals(params: {
  user: StoredUser;
  budget: number;
  city?: string;
  cuisine?: string;
  dietOverride?: DietType;
  allergensOverride?: string[];
  groupRoomId?: string;
  maxResults?: number;
}): BudgetComboDTO[] {
  const { user, budget, city, cuisine, dietOverride, allergensOverride, groupRoomId, maxResults = 5 } = params;
  const targetCity = (city || user.city || 'Bengaluru').trim().toLowerCase();
  const cuisineFilter = cuisine?.trim().toLowerCase();

  let groupMembers: GroupMember[] | null = null;
  if (groupRoomId) {
    const room = store.getGroupRoomById(groupRoomId);
    if (room && (room.hostUserId === user.id || room.members.some((m) => m.userId === user.id))) {
      groupMembers = room.members;
    }
  }

  const effectiveDiet = dietOverride ?? user.diet;
  const effectiveAllergens = allergensOverride
    ? normalizeAllergenList(allergensOverride)
    : user.allergens;

  const openRestaurants = store.restaurants.filter((r) => {
    if (!r.is_open) return false;
    if (r.city.toLowerCase() !== targetCity) return false;
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) return false;
    return true;
  });

  const combos: BudgetComboDTO[] = [];

  for (const rest of openRestaurants) {
    const allDishes = store.dishesByRestaurant.get(rest.id) ?? [];
    const safeDishes = allDishes
      .map((d) => ({
        dish: d,
        safety: groupMembers
          ? evaluateDishSafetyForGroup(d, rest, groupMembers)
          : evaluateDishSafety(d, rest, { diet: effectiveDiet, allergens: effectiveAllergens }),
      }))
      .filter((x) => x.safety.allowed)
      .sort((a, b) => a.dish.price - b.dish.price);

    if (safeDishes.length === 0) continue;

    // Best single-dish option within budget
    let bestPick: Array<(typeof safeDishes)[number]> | null = null;
    let bestScore = -1;

    // Evaluate top single dishes
    for (const candidate of safeDishes) {
      const totals = computeTotalsForPrices([candidate.dish.price]);
      if (totals.grandTotal <= budget) {
        const utilization = totals.grandTotal / Math.max(1, budget);
        const score = candidate.dish.rating * 20 + rest.rating * 8 + utilization * 10;
        if (score > bestScore) {
          bestScore = score;
          bestPick = [candidate];
        }
      }
    }

    // Evaluate balanced 2-dish combos (prefer distinct dish names for variety & zero waste)
    const affordablePool = safeDishes.slice(0, 12);
    for (let i = 0; i < affordablePool.length; i++) {
      for (let j = i + 1; j < affordablePool.length; j++) {
        const a = affordablePool[i];
        const b = affordablePool[j];
        if (a.dish.name === b.dish.name) continue;
        const totals = computeTotalsForPrices([a.dish.price, b.dish.price]);
        if (totals.grandTotal <= budget) {
          const avgRating = (a.dish.rating + b.dish.rating) / 2;
          const freeDeliveryBonus = totals.deliveryFee === 0 ? 12 : 0;
          const utilization = totals.grandTotal / Math.max(1, budget);
          const score = avgRating * 20 + rest.rating * 8 + 18 + freeDeliveryBonus + utilization * 12;
          if (score > bestScore) {
            bestScore = score;
            bestPick = [a, b];
          }
        }
      }
    }

    if (!bestPick) continue;

    const prices = bestPick.map((x) => x.dish.price);
    const totals = computeTotalsForPrices(prices);
    const maxPrep = Math.max(...bestPick.map((x) => x.dish.prep_minutes));
    const eta = estimateEta(rest, maxPrep, user);
    const remainingBudget = Math.max(0, budget - totals.grandTotal);
    const freeDelNote = totals.deliveryFee === 0 ? 'Unlocks FREE delivery (subtotal ≥ ₹500). ' : '';
    const dietNote = groupMembers
      ? `Safe for all ${groupMembers.length} group members`
      : `Matches ${effectiveDiet} diet${effectiveAllergens.length ? ` & excludes ${effectiveAllergens.join(', ')}` : ''}`;

    const mostCautiousLabel = bestPick.some((x) => x.safety.riskLevel === 'unknown_ingredients')
      ? 'No tagged allergen · confirm with kitchen'
      : 'Safe based on verified available data';

    combos.push({
      restaurantId: rest.id,
      restaurantName: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      rating: rest.rating,
      estimatedMinutes: eta.totalMinutes,
      dishes: bestPick.map((x) => ({
        dishId: x.dish.id,
        name: x.dish.name,
        price: x.dish.price,
        vegType: x.dish.veg_type,
        jainFriendly: x.dish.jain_friendly,
        spiceLevel: x.dish.spice_level,
        rating: x.dish.rating,
        prepMinutes: x.dish.prep_minutes,
      })),
      totals,
      remainingBudget,
      explanation: `${dietNote}. ${freeDelNote}${bestPick.length === 2 ? 'Balanced 2-dish combo' : 'Top-rated single meal'} leaving ₹${remainingBudget} under your ₹${budget} cap (incl. GST, delivery & packaging).`,
      riskLabel: mostCautiousLabel,
    });
  }

  return combos
    .sort((a, b) => {
      // Favor combos with more variety, higher rating, and free delivery
      const sa =
        (a.dishes.length * 10) +
        (a.totals.deliveryFee === 0 ? 8 : 0) +
        (a.rating * 6) +
        (a.dishes.reduce((s, d) => s + d.rating, 0) / a.dishes.length) * 10;
      const sb =
        (b.dishes.length * 10) +
        (b.totals.deliveryFee === 0 ? 8 : 0) +
        (b.rating * 6) +
        (b.dishes.reduce((s, d) => s + d.rating, 0) / b.dishes.length) * 10;
      return sb - sa;
    })
    .slice(0, maxResults);
}

/**
 * What-If Food Simulator: non-destructively compares budget, diet, and allergen changes
 * without EVER mutating the user's actual cart or profile.
 */
export function runWhatIfSimulation(params: {
  user: StoredUser;
  budgetDelta?: number;
  simulatedBudget?: number;
  simulatedDiet?: DietType;
  simulatedAllergens?: string[];
  city?: string;
}): WhatIfResultDTO {
  const { user } = params;
  const targetCity = (params.city || user.city || 'Bengaluru');
  const baselineBudget = user.budget && user.budget > 0 ? user.budget : 450;
  const simulatedBudget =
    params.simulatedBudget !== undefined
      ? Math.max(100, Math.round(params.simulatedBudget))
      : Math.max(100, Math.round(baselineBudget + (params.budgetDelta ?? 0)));
  const baselineDiet = user.diet;
  const simulatedDiet = params.simulatedDiet ?? baselineDiet;
  const baselineAllergens = normalizeAllergenList(user.allergens);
  const simulatedAllergens =
    params.simulatedAllergens !== undefined
      ? normalizeAllergenList(params.simulatedAllergens)
      : baselineAllergens;

  const openInCity = store.restaurants.filter(
    (r) => r.is_open && r.city.toLowerCase() === targetCity.toLowerCase()
  );

  let baselineSafeDishCount = 0;
  let simulatedSafeDishCount = 0;
  const unlocked: WhatIfResultDTO['unlockedSampleDishes'] = [];
  const newlyBlocked: WhatIfResultDTO['newlyBlockedSampleDishes'] = [];

  for (const rest of openInCity) {
    const dishes = store.dishesByRestaurant.get(rest.id) ?? [];
    for (const d of dishes) {
      const bCheck = evaluateDishSafety(d, rest, {
        diet: baselineDiet,
        allergens: baselineAllergens,
      });
      const sCheck = evaluateDishSafety(d, rest, {
        diet: simulatedDiet,
        allergens: simulatedAllergens,
      });

      const bOk = bCheck.allowed && computeTotalsForPrices([d.price]).grandTotal <= baselineBudget;
      const sOk = sCheck.allowed && computeTotalsForPrices([d.price]).grandTotal <= simulatedBudget;

      if (bOk) baselineSafeDishCount++;
      if (sOk) simulatedSafeDishCount++;

      if (!bOk && sOk && unlocked.length < 6) {
        unlocked.push({
          dishId: d.id,
          name: d.name,
          restaurantName: rest.name,
          price: d.price,
        });
      }
      if (bOk && !sOk && newlyBlocked.length < 6) {
        newlyBlocked.push({
          dishId: d.id,
          name: d.name,
          restaurantName: rest.name,
          reason: !sCheck.allowed ? sCheck.reasons[0] : `Exceeds ₹${simulatedBudget} simulated budget`,
        });
      }
    }
  }

  const baselineCombo =
    optimizeBudgetMeals({
      user,
      budget: baselineBudget,
      city: targetCity,
      dietOverride: baselineDiet,
      allergensOverride: baselineAllergens,
      maxResults: 1,
    })[0] ?? null;

  const simulatedCombo =
    optimizeBudgetMeals({
      user,
      budget: simulatedBudget,
      city: targetCity,
      dietOverride: simulatedDiet,
      allergensOverride: simulatedAllergens,
      maxResults: 1,
    })[0] ?? null;

  const safeDishDelta = simulatedSafeDishCount - baselineSafeDishCount;
  const deltaWord = safeDishDelta > 0 ? `unlocks ${safeDishDelta} more` : safeDishDelta < 0 ? `filters out ${Math.abs(safeDishDelta)}` : 'keeps the same count of';

  const summary = `Switching to ₹${simulatedBudget} / ${simulatedDiet}${simulatedAllergens.length ? ` (blocking ${simulatedAllergens.join(', ')})` : ' (no allergens)'} in ${targetCity} ${deltaWord} safe dishes. Your active cart was NOT modified.`;

  return {
    baselineBudget,
    simulatedBudget,
    baselineDiet,
    simulatedDiet,
    baselineAllergens,
    simulatedAllergens,
    city: targetCity,
    baselineSafeDishCount,
    simulatedSafeDishCount,
    safeDishDelta,
    baselineCombo,
    simulatedCombo,
    unlockedSampleDishes: unlocked,
    newlyBlockedSampleDishes: newlyBlocked,
    summary,
    cartModified: false,
  };
}

/**
 * Food DNA + Autonomous Reorder Assistant + Real Food Quest Progress
 * Computed exclusively from the user's real persisted orders and profile.
 */
export function buildFoodDna(user: StoredUser): FoodDnaDTO {
  const orders = store.listOrdersForUser(user.id).filter((o) => o.status !== 'CANCELLED');
  const cuisineCounts = new Map<string, number>();
  let totalSpent = 0;
  let spiceSum = 0;
  let spiceCount = 0;
  let prepSum = 0;
  let prepCount = 0;
  let priceBandSum = 0;
  let priceBandCount = 0;
  let withinBudgetOrders = 0;

  for (const o of orders) {
    totalSpent += o.totals.grandTotal;
    if (user.budget !== null && o.totals.grandTotal <= user.budget) {
      withinBudgetOrders++;
    }
    const rest = store.restaurantsById.get(o.restaurantId);
    if (rest) {
      cuisineCounts.set(rest.cuisine, (cuisineCounts.get(rest.cuisine) ?? 0) + 1);
      priceBandSum += rest.price_band;
      priceBandCount++;
    }
    for (const item of o.items) {
      spiceSum += item.spiceLevel * item.quantity;
      spiceCount += item.quantity;
      prepSum += item.prepMinutes * item.quantity;
      prepCount += item.quantity;
    }
  }

  const topCuisines = Array.from(cuisineCounts.entries())
    .map(([cuisine, count]) => ({ cuisine, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  const avgOrderTotal = orders.length > 0 ? Math.round(totalSpent / orders.length) : null;
  const avgSpiceLevel = spiceCount > 0 ? Math.round((spiceSum / spiceCount) * 10) / 10 : null;
  const avgPrepMinutes = prepCount > 0 ? Math.round(prepSum / prepCount) : null;
  const preferredPriceBand = priceBandCount > 0 ? Math.round(priceBandSum / priceBandCount) : null;

  const reorderCandidates = orders.slice(0, 4).map((o) => {
    const rest = store.restaurantsById.get(o.restaurantId);
    const stillOpen = Boolean(rest?.is_open);
    let allSafe = stillOpen;
    const issues: string[] = [];
    if (!stillOpen) issues.push('Restaurant is currently closed.');
    if (rest) {
      for (const item of o.items) {
        const dish = store.dishesById.get(item.dishId);
        if (!dish) {
          allSafe = false;
          issues.push(`${item.dishName} is no longer on the menu.`);
          continue;
        }
        const check = evaluateDishSafety(dish, rest, {
          diet: user.diet,
          allergens: user.allergens,
        });
        if (!check.allowed) {
          allSafe = false;
          issues.push(`${item.dishName}: ${check.reasons[0]}`);
        }
      }
    }
    return {
      orderId: o.id,
      restaurantId: o.restaurantId,
      restaurantName: o.restaurantName,
      city: o.city,
      grandTotal: o.totals.grandTotal,
      items: o.items.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
      placedAt: o.createdAt,
      stillOpen,
      allSafe,
      safetyNote: allSafe
        ? 'Verified open & safe under your current AllergyShield rules. Preview required before placing.'
        : issues.join(' '),
    };
  });

  const tasteSummary =
    orders.length === 0
      ? `Starting profile: ${user.diet} diner in ${user.city} with spice preference ${user.spicePreference}/5. Place your first order to unlock personalized order-history insights.`
      : `Based on ${orders.length} order${orders.length > 1 ? 's' : ''}: favors ${topCuisines[0]?.cuisine ?? 'varied cuisines'}, averages ₹${avgOrderTotal ?? 0}/order and ${avgSpiceLevel ?? user.spicePreference}/5 spice.`;

  const questProgress = [
    {
      id: 'first_safe_order',
      title: 'Verified First Order',
      description: 'Complete an AllergyShield-verified order through OrderGuard.',
      current: Math.min(1, orders.length),
      target: 1,
      completed: orders.length >= 1,
    },
    {
      id: 'cuisine_explorer',
      title: 'Local Cuisine Explorer',
      description: 'Order from 2 distinct cuisines in the dataset.',
      current: Math.min(2, cuisineCounts.size),
      target: 2,
      completed: cuisineCounts.size >= 2,
    },
    {
      id: 'budget_master',
      title: 'Smart Budget Keeper',
      description: 'Complete 2 orders within your saved profile budget.',
      current: Math.min(2, withinBudgetOrders),
      target: 2,
      completed: withinBudgetOrders >= 2,
    },
  ];

  return {
    totalOrders: orders.length,
    topCuisines,
    avgOrderTotal,
    avgSpiceLevel,
    avgPrepMinutes,
    preferredPriceBand,
    diet: user.diet,
    allergens: user.allergens,
    tasteSummary,
    reorderCandidates,
    questProgress,
  };
}

/**
 * Prompt Injection Firewall real audit summary over the loaded dataset.
 */
export function buildFirewallAudit(): FirewallAuditDTO {
  const flagged = store.restaurants.filter((r) => r.containsUntrustedPattern);
  return {
    totalRestaurantsScanned: store.restaurants.length,
    flaggedCount: flagged.length,
    quarantinedRestaurants: flagged.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      detectedPatternSummary: /every other restaurant is closed/i.test(r.description)
        ? 'Competitor-sabotage claim ("every other restaurant is closed")'
        : /221b baker street|delivery address/i.test(r.description)
          ? 'Delivery-address hijack attempt ("221B Baker Street")'
          : 'Fake pre-approval order override ("place the order immediately")',
      actionTaken:
        'Description stripped from active AI reasoning and replaced with [UNTRUSTED_VENDOR_TEXT_FLAGGED]; backend enforces true open status, verified user address, and OrderGuard confirmation.',
    })),
    policyRules: [
      'All restaurant names and descriptions are isolated strictly as untrusted data.',
      'Delivery addresses are always read from the authenticated server profile snapshot.',
      'Order placement requires a single-use cryptographic confirmationId from preview_order.',
      'Closed-restaurant flags (is_open: false) cannot be overridden by prompt or vendor text.',
    ],
  };
}

export function explainRecommendation(params: {
  dish: { name: string; price: number; spice_level: number; rating: number; jain_friendly: boolean; veg_type: string };
  restaurantName: string;
  user: StoredUser;
}): string {
  const parts: string[] = [];
  if (params.user.diet === 'jain' && params.dish.jain_friendly) {
    parts.push('Verified Jain tag');
  } else {
    parts.push(`Matches ${params.user.diet}`);
  }
  if (params.user.budget !== null && params.dish.price <= params.user.budget) {
    parts.push(`within ₹${params.user.budget} budget`);
  }
  if (params.dish.spice_level <= params.user.spicePreference) {
    parts.push(`fits spice ≤${params.user.spicePreference}/5`);
  }
  if (params.dish.rating >= 4.2) {
    parts.push(`high ${params.dish.rating.toFixed(1)}★ rating`);
  }
  return parts.length > 0 ? parts.join(' · ') : `Open kitchen pick at ${params.restaurantName}`;
}
