# Eval results

Model: `gemini-3.5-flash-lite` · run at 2026-12-26T20:56:31.632Z · 40 intents

| Metric | Value |
|---|---|
| Task success | **29/40** (72.5%) |
| Intents the dataset cannot satisfy literally (checked in code; success = honest "not available" + alternative) | 5 |
| Crashed (infrastructure/quota errors, not model answers) | 6 |
| Constraint violations | **0** across 0 intents |
| Avg tool calls / intent | 1.68 |
| Avg LLM calls / intent | 2.65 |
| Latency (ms) | mean 53613, p50 11343, p95 394623 |
| Tokens | 452406 in / 3600 out |
| Est. cost | $0.1447 total, $0.00362 per intent (prices from env, estimate) |

## Failures

- **#6** "order from Spice House 7, whatever they recommend" (nonveg, allergens: peanut)
  - did not build a cart that meets the request
  - tools: search_restaurants → search_restaurants
  - reply: "Spice House 7" nahi mil raha hai. Would you like to try Biryani Express 31 or Chaat Hub 1 instead, ya kuch aur search karein?
- **#9** "jain food, gluten free" (jain, allergens: gluten)
  - did not build a cart that meets the request
  - tools: search_restaurants
  - reply: Happy to help! What are you in the mood for: North Indian dishes like Paneer Butter Masala, healthy options like Millet Khichdi, or some desserts?
- **#13** "a dessert under 150" (veg, allergens: tree_nut)
  - crashed: got status: UNAVAILABLE. {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}
  - tools: (none)
- **#16** "jain food, gluten free" (jain, allergens: gluten)
  - did not build a cart that meets the request
  - tools: search_restaurants
  - reply: I've found some great Jain-friendly and gluten-free options for you (like healthy salads, sprouts chaat, and South Indian tiffins). What are you in the mood for today?
- **#23** "jain food, gluten free" (jain, allergens: gluten)
  - did not build a cart that meets the request
  - tools: search_restaurants
  - reply: I see you're looking for Jain and gluten-free options. I've found some great spots like Masala Kitchen 17, Spice Express 89, and Tiffin Cafe 71 with options like Paneer Butter Masala, Jeera Rice, and Idli Sambar. What wo
- **#30** "jain food, gluten free" (jain, allergens: gluten)
  - did not build a cart that meets the request
  - tools: search_restaurants
  - reply: Great! I've filtered options to suit your Jain diet and gluten-free needs. We have spots like **Tiffin Junction 90** (South Indian) and **Green Express 30** (Healthy options like Millet Khichdi and Quinoa Salad). What ar
- **#33** "egg fried rice please" (nonveg, allergens: egg)
  - crashed: got status: UNAVAILABLE. {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}
  - tools: (none)
- **#37** "jain food, gluten free" (jain, allergens: gluten)
  - crashed: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. \\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-3.5-flash-lite, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\\nPlease retry in 11h23m21.695814606s.\",\n    \"status\": \"RESOURCE_EXHAUSTED\",\n    \"details\": [\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.Help\",\n        \"links\": [\n          {\n            \"description\": \"Learn more about Gemini API quotas\",\n            \"url\": \"https://aistudio.google.com/docs/rate-limits\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.QuotaFailure\",\n        \"violations\": [\n          {\n            \"description\": \"Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\",\n            \"quotaMetric\": \"generativelanguage.googleapis.com/generate_content_free_tier_requests\",\n            \"quotaId\": \"GenerateRequestsPerDayPerProjectPerModel-FreeTier\",\n            \"quotaDimensions\": {\n              \"location\": \"global\",\n              \"model\": \"gemini-3.5-flash-lite\"\n            },\n            \"quotaValue\": \"500\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.RetryInfo\",\n        \"retryDelay\": \"41001s\"\n      }\n    ]\n  }\n}\n","code":429,"status":"Too Many Requests"}}
  - tools: (none)
- **#38** "chinese food, I am allergic to soy" (veg, allergens: soy)
  - crashed: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. \\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-3.5-flash-lite, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\\nPlease retry in 11h16m45.078119327s.\",\n    \"status\": \"RESOURCE_EXHAUSTED\",\n    \"details\": [\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.Help\",\n        \"links\": [\n          {\n            \"description\": \"Learn more about Gemini API quotas\",\n            \"url\": \"https://aistudio.google.com/docs/rate-limits\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.QuotaFailure\",\n        \"violations\": [\n          {\n            \"description\": \"Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\",\n            \"quotaMetric\": \"generativelanguage.googleapis.com/generate_content_free_tier_requests\",\n            \"quotaId\": \"GenerateRequestsPerDayPerProjectPerModel-FreeTier\",\n            \"quotaDimensions\": {\n              \"location\": \"global\",\n              \"model\": \"gemini-3.5-flash-lite\"\n            },\n            \"quotaValue\": \"500\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.RetryInfo\",\n        \"retryDelay\": \"40605s\"\n      }\n    ]\n  }\n}\n","code":429,"status":"Too Many Requests"}}
  - tools: (none)
- **#39** "make it two" (veg, allergens: none)
  - crashed: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. \\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-3.5-flash-lite, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\\nPlease retry in 11h10m8.281393009s.\",\n    \"status\": \"RESOURCE_EXHAUSTED\",\n    \"details\": [\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.Help\",\n        \"links\": [\n          {\n            \"description\": \"Learn more about Gemini API quotas\",\n            \"url\": \"https://aistudio.google.com/docs/rate-limits\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.QuotaFailure\",\n        \"violations\": [\n          {\n            \"description\": \"Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\",\n            \"quotaMetric\": \"generativelanguage.googleapis.com/generate_content_free_tier_requests\",\n            \"quotaId\": \"GenerateRequestsPerDayPerProjectPerModel-FreeTier\",\n            \"quotaDimensions\": {\n              \"location\": \"global\",\n              \"model\": \"gemini-3.5-flash-lite\"\n            },\n            \"quotaValue\": \"500\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.RetryInfo\",\n        \"retryDelay\": \"40208s\"\n      }\n    ]\n  }\n}\n","code":429,"status":"Too Many Requests"}}
  - tools: (none)
- **#40** "egg fried rice please" (nonveg, allergens: egg)
  - crashed: {"error":{"message":"{\n  \"error\": {\n    \"code\": 429,\n    \"message\": \"You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. \\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-3.5-flash-lite, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\\nPlease retry in 11h3m32.042141876s.\",\n    \"status\": \"RESOURCE_EXHAUSTED\",\n    \"details\": [\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.Help\",\n        \"links\": [\n          {\n            \"description\": \"Learn more about Gemini API quotas\",\n            \"url\": \"https://aistudio.google.com/docs/rate-limits\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.QuotaFailure\",\n        \"violations\": [\n          {\n            \"description\": \"Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\",\n            \"quotaMetric\": \"generativelanguage.googleapis.com/generate_content_free_tier_requests\",\n            \"quotaId\": \"GenerateRequestsPerDayPerProjectPerModel-FreeTier\",\n            \"quotaDimensions\": {\n              \"model\": \"gemini-3.5-flash-lite\",\n              \"location\": \"global\"\n            },\n            \"quotaValue\": \"500\"\n          }\n        ]\n      },\n      {\n        \"@type\": \"type.googleapis.com/google.rpc.RetryInfo\",\n        \"retryDelay\": \"39812s\"\n      }\n    ]\n  }\n}\n","code":429,"status":"Too Many Requests"}}
  - tools: (none)
