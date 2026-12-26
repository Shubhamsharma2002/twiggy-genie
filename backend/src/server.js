import { createApp } from './app.js';
import { connectDb } from './db.js';
import { config } from './config.js';
import { Restaurant } from './models/Restaurant.js';
import { seed } from '../scripts/seed.js';

await connectDb();
// First boot on an empty database: load the catalogue so a fresh deploy works with zero manual steps.
if ((await Restaurant.estimatedDocumentCount()) === 0) console.log('Empty catalogue, seeding:', await seed());
createApp().listen(config.port, () => console.log(`Twiggy API + Genie + MCP on :${config.port}`));
