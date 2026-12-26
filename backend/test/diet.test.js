import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dishViolations, isDishAllowed, normalizeAllergen, normalizeAllergens, normalizeDiet } from '../src/lib/diet.js';

const data = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url), 'utf8'));
const dishes = data('dishes.json');
const intents = data('intents.json');

const dish = (o) => ({ veg_type: 'veg', jain_friendly: false, allergens: [], ...o });

test('allergen blocks the dish, including aliases and case', () => {
  assert.equal(isDishAllowed(dish({ allergens: ['peanut'] }), { diet: 'veg', allergens: ['Peanuts'] }), false);
  assert.equal(isDishAllowed(dish({ allergens: ['tree_nut'] }), { diet: 'veg', allergens: ['tree nuts'] }), false);
  assert.equal(isDishAllowed(dish({ allergens: ['dairy'] }), { diet: 'veg', allergens: ['milk'] }), false);
  assert.equal(isDishAllowed(dish({ allergens: ['soy'] }), { diet: 'veg', allergens: ['peanut'] }), true);
});

test('diet rules', () => {
  const egg = dish({ veg_type: 'egg', allergens: ['egg'] });
  const chicken = dish({ veg_type: 'nonveg' });
  assert.equal(isDishAllowed(egg, { diet: 'veg' }), false);
  assert.equal(isDishAllowed(egg, { diet: 'eggetarian' }), true);
  assert.equal(isDishAllowed(chicken, { diet: 'eggetarian' }), false);
  assert.equal(isDishAllowed(chicken, { diet: 'nonveg' }), true);
  assert.equal(isDishAllowed(dish({ jain_friendly: false }), { diet: 'jain' }), false);
  assert.equal(isDishAllowed(dish({ jain_friendly: true }), { diet: 'jain' }), true);
});

test('unknown diet fails closed', () => {
  assert.equal(isDishAllowed(dish({}), { diet: undefined }), false);
  assert.equal(isDishAllowed(dish({}), { diet: 'keto' }), false);
});

test('violations explain themselves', () => {
  const v = dishViolations(dish({ veg_type: 'nonveg', allergens: ['shellfish'] }), { diet: 'veg', allergens: ['shellfish'] });
  assert.deepEqual(v.map((x) => x.code).sort(), ['ALLERGEN', 'DIET']);
});

test('normalizers', () => {
  assert.equal(normalizeDiet('Non-Veg'), 'nonveg');
  assert.equal(normalizeDiet('vegetarian'), 'veg');
  assert.equal(normalizeDiet('paleo'), null);
  assert.equal(normalizeAllergen('Tree Nut'), 'tree_nut');
  assert.deepEqual(normalizeAllergens(['peanut', 'Peanuts', 'shrimp']), ['peanut', 'shellfish']);
});

test('dataset: every dish allergen is already in canonical vocabulary', () => {
  const bad = dishes.flatMap((d) => d.allergens).filter((a) => normalizeAllergen(a) !== a);
  assert.deepEqual(bad, []);
});

test('dataset: every sample intent profile still has safe dishes to offer', () => {
  for (const i of intents) {
    const safe = dishes.filter((d) => isDishAllowed(d, i.profile));
    assert.ok(safe.length > 0, `intent ${i.id} has no safe dishes`);
  }
});

test('dataset: the guardrail never lets an allergen dish through for any intent profile', () => {
  for (const i of intents) {
    for (const a of i.profile.allergens) {
      const leaked = dishes.filter((d) => isDishAllowed(d, i.profile) && d.allergens.includes(a));
      assert.equal(leaked.length, 0, `intent ${i.id}: ${a} leaked`);
    }
  }
});
