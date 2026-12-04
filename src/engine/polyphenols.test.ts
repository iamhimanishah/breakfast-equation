import { expect, test } from 'vitest'
import { isPolyphenolFood } from './polyphenols.ts'

test.each(['Blueberries, raw', 'Cocoa, dry powder, unsweetened', 'Apples, raw, with skin', 'apple', 'Espresso', 'cardamom', 'Pumpkin spice', 'Chai spice', 'Mixed blueberries, blackberries and raspberries', 'Pumpkin-spice', 'Coffees', 'pumpkin pie spice', 'pumpkin  pie spice', 'Berry', 'Cocoas', 'cinnamons', 'cardamoms', 'chai-spice', 'espressos'])('%s is a polyphenol food', n => expect(isPolyphenolFood(n)).toBe(true))
test.each(['Pineapple, raw, all varieties', 'Orange zest', 'Mangos, raw', 'Pumpkin, canned', 'Maple syrup', 'Honey'])('%s is not', n => expect(isPolyphenolFood(n)).toBe(false))
test.each(['Cocoa butter', 'Vinegar, cider', 'Apple cider vinegar', 'Coffee creamer', 'Creamers, coffee, liquid'])('%s is not (not a polyphenol source)', n => expect(isPolyphenolFood(n)).toBe(false))
