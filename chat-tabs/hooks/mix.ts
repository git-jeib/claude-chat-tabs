export const EASE_MS = 150

/** The color `amount` (0 to 1) of the way between two hex colors, eased. */
export const mix = (from: string, to: string, amount: number) => {
  if (amount <= 0) return from
  if (amount >= 1) return to
  const eased = amount * amount * (3 - 2 * amount)
  const channel = (color: string, i: number) => parseInt(color.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2]
    .map(i => Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * eased))
    .map(value => value.toString(16).padStart(2, '0'))
    .join('')}`
}
