// Guardrail core. Pure functions, no DB, no LLM. Everything that decides
// "may this dish go in this user's cart?" lives here so it can be unit-tested
// and enforced server-side no matter what the model says.

export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'];
export const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'];

const DIET_ALIASES = {
  veg: 'veg', vegetarian: 'veg', 'pure veg': 'veg',
  jain: 'jain',
  eggetarian: 'eggetarian', egg: 'eggetarian',
  nonveg: 'nonveg', 'non-veg': 'nonveg', 'non veg': 'nonveg', 'non-vegetarian': 'nonveg', nonvegetarian: 'nonveg',
};

const ALLERGEN_ALIASES = {
  peanuts: 'peanut', groundnut: 'peanut', groundnuts: 'peanut',
  nuts: 'tree_nut', 'tree nut': 'tree_nut', 'tree nuts': 'tree_nut', tree_nuts: 'tree_nut', treenut: 'tree_nut',
  almond: 'tree_nut', cashew: 'tree_nut',
  milk: 'dairy', lactose: 'dairy',
  eggs: 'egg',
  shrimp: 'shellfish', prawn: 'shellfish', prawns: 'shellfish', seafood: 'shellfish', crab: 'shellfish',
  wheat: 'gluten',
  soya: 'soy',
};

export function normalizeDiet(input) {
  if (!input) return null;
  return DIET_ALIASES[String(input).trim().toLowerCase()] || null;
}

export function normalizeAllergen(input) {
  const k = String(input).trim().toLowerCase().replace(/[\s-]+/g, ' ');
  const underscored = k.replace(/ /g, '_');
  if (ALLERGENS.includes(underscored)) return underscored;
  return ALLERGEN_ALIASES[k] || ALLERGEN_ALIASES[underscored] || underscored;
}

export function normalizeAllergens(list = []) {
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

/**
 * Why this dish must NOT be added for this profile. Empty array = allowed.
 * dish: { veg_type: 'veg'|'egg'|'nonveg', jain_friendly, allergens: [] }
 * profile: { diet, allergens: [] }
 */
export function dishViolations(dish, profile) {
  const reasons = [];
  const userAllergens = normalizeAllergens(profile.allergens || []);
  const dishAllergens = normalizeAllergens(dish.allergens || []);

  for (const a of userAllergens) {
    if (dishAllergens.includes(a)) reasons.push({ code: 'ALLERGEN', allergen: a, message: `Contains ${a}, which you are allergic to.` });
  }

  switch (profile.diet) {
    case 'jain':
      if (dish.veg_type !== 'veg' || !dish.jain_friendly) reasons.push({ code: 'DIET', diet: 'jain', message: 'Not Jain-friendly.' });
      break;
    case 'veg':
      if (dish.veg_type !== 'veg') reasons.push({ code: 'DIET', diet: 'veg', message: `Not vegetarian (${dish.veg_type}).` });
      break;
    case 'eggetarian':
      if (dish.veg_type === 'nonveg') reasons.push({ code: 'DIET', diet: 'eggetarian', message: 'Contains meat or fish.' });
      break;
    case 'nonveg':
      break;
    default:
      // Unknown diet: fail closed.
      reasons.push({ code: 'DIET', diet: String(profile.diet), message: 'Diet preference unknown; set your diet in your profile first.' });
  }
  return reasons;
}

export const isDishAllowed = (dish, profile) => dishViolations(dish, profile).length === 0;
