// Foods the article links to polyphenols. Drives the unscored "polyphenol" badge only.
// Whole words, any case, singular or plural.
const POLYPHENOL_FOOD = /\b(?:(?:blue|black|rasp|straw|cran)?berr(?:y|ies)|cocoa|apples?|espressos?|coffee|cardamom|cinnamon|pumpkin(?: pie)? spice|chai)\b/i

export function isPolyphenolFood(name: string): boolean {
  return POLYPHENOL_FOOD.test(name)
}
