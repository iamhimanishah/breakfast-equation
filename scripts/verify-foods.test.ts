import { expect, test } from 'vitest'
import type { Food } from '../src/engine/types.ts'
import { verifyFoods, type VerifiedEntries } from './verify-foods.ts'

const oats: Food = {
  fdcId: 173904,
  name: 'Cereals, oats, regular and quick, not fortified, dry',
  source: 'sr_legacy',
  per100g: { kcal: 379, protein: 13.15, fiber: 10.1, iron: 4.25, vitaminD: 0, omega3: 0.1 },
  portions: [],
  omega3Basis: 'total',
}

const verified: VerifiedEntries = {
  _source: 'test',
  'rolled oats': { fdcId: 173904, desc: oats.name, kcal: 379, p: 13.2, f: 10.1, fe: 4.25, d: 0, ala18_3: 0.1, b12: null },
}

test('passes when built values match the verified values within display rounding', () => {
  expect(verifyFoods([oats], verified)).toEqual([])
})

test('reports a food missing from the build', () => {
  expect(verifyFoods([], verified)).toEqual(['rolled oats (173904): not in foods.json'])
})

test('reports a value that differs beyond rounding', () => {
  const off = { ...oats, per100g: { ...oats.per100g, iron: 5 } }
  expect(verifyFoods([off], verified)).toEqual(['rolled oats (173904): iron is 5, verified 4.25'])
})

test('reports a verified number that the build lacks, but accepts null as missing', () => {
  const noFiber = { ...oats, per100g: { ...oats.per100g, fiber: undefined } }
  expect(verifyFoods([noFiber], verified)).toEqual(['rolled oats (173904): fiber is missing, verified 10.1'])
})

test('compares omega-3 with ala_n3 when present, else ala18_3', () => {
  const v: VerifiedEntries = { chia: { fdcId: 170554, desc: 'chia', ala18_3: 17.8, ala_n3: 17.552 } }
  const chia: Food = { fdcId: 170554, name: 'chia', source: 'sr_legacy', per100g: { omega3: 17.552 }, portions: [] }
  expect(verifyFoods([chia], v)).toEqual([])
})

test('skips label (Branded) entries, which are not in the USDA build', () => {
  const v: VerifiedEntries = { pea: { fdcId: 2582290, desc: 'pea protein', dataType: 'Branded', p: 80 } }
  expect(verifyFoods([], v)).toEqual([])
})

test('tolerance edges: 0.051 absolute for small values, 0.6% for large ones', () => {
  const v: VerifiedEntries = { x: { fdcId: 1, desc: 'x', p: 1.2, k: 1000 } }
  const food = (protein: number, potassium: number): Food => ({ fdcId: 1, name: 'x', source: 'sr_legacy', per100g: { protein, potassium }, portions: [] })
  expect(verifyFoods([food(1.15, 1006)], v)).toEqual([])
  expect(verifyFoods([food(1.14, 1000)], v)).toEqual(['x (1): protein is 1.14, verified 1.2'])
  expect(verifyFoods([food(1.2, 1006.1)], v)).toEqual(['x (1): potassium is 1006.1, verified 1000'])
})
