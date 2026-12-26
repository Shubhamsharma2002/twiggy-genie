import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/twiggy',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  // Used only to ESTIMATE cost in evals (USD per 1M tokens). Check current pricing and set in .env.
  priceInPerM: Number(process.env.GEMINI_PRICE_IN || 0.3),
  priceOutPerM: Number(process.env.GEMINI_PRICE_OUT || 2.5),
  simStepSeconds: Number(process.env.SIM_STEP_SECONDS || 4),
  tokenTtlDays: 30,
  confirmationTtlMs: 5 * 60 * 1000,
  highValueThreshold: 2000, // rupees; above this we ask again before ordering
};

export const DELIVERY_FEE = 0; // launch promo: free delivery, so "under ₹300" means dishes under ₹300
export const MAX_LINE_QTY = 20;
