import crypto from 'node:crypto';

export const round2 = (n) => Math.round(n * 100) / 100;

export function computeTotals(lines, deliveryFee) {
  const subtotal = round2(lines.reduce((s, l) => s + l.price * l.quantity, 0));
  return { subtotal, delivery_fee: deliveryFee, total: round2(subtotal + deliveryFee) };
}

// Binds a confirmation id to *exactly* what the user was shown: restaurant,
// every dish + quantity + live price, and the delivery location. Any change
// (cart edit, price change, new address) changes the fingerprint and kills the id.
export function cartFingerprint({ restaurantId, lines, address }) {
  const canon = {
    r: restaurantId,
    l: [...lines].sort((a, b) => a.dishId.localeCompare(b.dishId)).map((x) => [x.dishId, x.quantity, x.price]),
    a: [address?.lat, address?.lng],
  };
  return crypto.createHash('sha256').update(JSON.stringify(canon)).digest('hex');
}
