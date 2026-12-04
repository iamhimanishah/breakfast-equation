// Foods the article links to polyphenols. Drives the unscored "polyphenol" badge only.
// Whole words, any case, singular or plural; hyphen or any whitespace between words.
const POLYPHENOL_FOOD = /\b(?:(?:blue|black|rasp|straw|cran)?berr(?:y|ies)|cocoas?|apples?|espressos?|coffees?|cardamoms?|cinnamons?|pumpkin(?:[-\s]+pie)?[-\s]+spices?|chais?)\b/i

// Products named after a listed food that are not polyphenol sources themselves.
const NOT_A_SOURCE = /\b(?:cocoa[-\s]+butter|creamers?|vinegars?)\b/i

export function isPolyphenolFood(name: string): boolean {
  return POLYPHENOL_FOOD.test(name) && !NOT_A_SOURCE.test(name)
}
