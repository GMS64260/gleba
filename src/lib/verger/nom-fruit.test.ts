import { expect, it } from "vitest"

import { nomDuFruit } from "./nom-fruit"

it.each([["Pommier", "Pommes"], ["pêcher", "Pêches"], [" Châtaignier ", "Châtaignes"], ["Vieux figuier du puits", "Vieux figuier du puits"]])("%s se vend « %s »", (espece, fruit) => {
  expect(nomDuFruit(espece)).toBe(fruit)
})
