import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import { connectDb } from '../src/db.js';
import { Restaurant } from '../src/models/Restaurant.js';
import { Dish } from '../src/models/Dish.js';
import { normalizeAllergens } from '../src/lib/diet.js';

const dataDir = new URL('../../data/', import.meta.url);
const load = async (f) => JSON.parse(await readFile(new URL(f, dataDir), 'utf8'));

export async function seed() {
  const restaurants = (await load('restaurants.json')).map(({ id, ...r }) => ({ _id: id, ...r }));
  const dishes = (await load('dishes.json')).map(({ id, allergens, ...d }) => ({ _id: id, ...d, allergens: normalizeAllergens(allergens) }));
  // Idempotent: replace catalogue data, never touch users/carts/orders.
  await Restaurant.deleteMany({});
  await Dish.deleteMany({});
  await Restaurant.insertMany(restaurants);
  await Dish.insertMany(dishes);
  return { restaurants: restaurants.length, dishes: dishes.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await connectDb();
  console.log('Seeded', await seed());
  await mongoose.disconnect();
}
