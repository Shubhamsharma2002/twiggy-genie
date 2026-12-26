// Order-status simulator. Status is a pure function of time since placement, so it
// needs no background job (works after restarts / on serverless) and is easy to test.
//
// Timeline in simulated minutes: ACCEPTED at 1, PREPARING at 2,
// OUT_FOR_DELIVERY once the slowest dish is ready, DELIVERED at the ETA.
// `secondsPerSimMinute` compresses time so a demo order finishes in a couple of minutes.
export const STATUS_FLOW = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
export const CANCELLABLE = ['PLACED', 'ACCEPTED'];

export function timeline({ maxPrep, etaMinutes }) {
  const ofd = Math.min(2 + maxPrep, etaMinutes - 1);
  return [
    { status: 'PLACED', atMin: 0 },
    { status: 'ACCEPTED', atMin: 1 },
    { status: 'PREPARING', atMin: 2 },
    { status: 'OUT_FOR_DELIVERY', atMin: Math.max(ofd, 3) },
    { status: 'DELIVERED', atMin: Math.max(etaMinutes, 4) },
  ];
}

export function statusAt(order, now, secondsPerSimMinute) {
  const elapsedMin = (now - new Date(order.placedAt).getTime()) / 1000 / secondsPerSimMinute;
  const steps = timeline(order);
  let current = steps[0];
  for (const s of steps) if (elapsedMin >= s.atMin) current = s;
  return { status: current.status, reached: steps.filter((s) => elapsedMin >= s.atMin), steps };
}
