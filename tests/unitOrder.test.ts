import { describe, expect, it } from "vitest";
import { compareUnitNumbers } from "../src/lib/units/unitOrder";

describe("Building-Aware Unit Sorting", () => {
  it("sorts RYHAN SQUARE B BLOCK, RYHAN SQUARE A BLOCK, and LONDON HOUSE 3 as GF -> UG -> FF -> SF -> TF -> 4th -> 5th -> Shop", () => {
    const shuffled = [
      "5th3",
      "Shop 2",
      "FF-2",
      "4th1",
      "UG-3",
      "TF-1",
      "SF-2",
      "4th,4,5",
      "Shop 1",
      "GF-1",
      "5th1",
      "FF-1",
      "UG-1",
      "4th2",
      "TF-3",
      "SF-1",
      "UG-2",
      "5th2",
      "FF-3",
      "TF-2",
      "4th3",
      "SF-3",
    ];

    const expected = [
      "GF-1",
      "UG-1",
      "UG-2",
      "UG-3",
      "FF-1",
      "FF-2",
      "FF-3",
      "SF-1",
      "SF-2",
      "SF-3",
      "TF-1",
      "TF-2",
      "TF-3",
      "4th1",
      "4th2",
      "4th3",
      "4th,4,5",
      "5th1",
      "5th2",
      "5th3",
      "Shop 1",
      "Shop 2",
    ];

    expect([...shuffled].sort((a, b) => compareUnitNumbers(a, b, "RYHAN SQUARE B BLOCK"))).toEqual(expected);
    expect([...shuffled].sort((a, b) => compareUnitNumbers(a, b, "RYHAN SQUARE A BLOCK"))).toEqual(expected);
    expect([...shuffled].sort((a, b) => compareUnitNumbers(a, b, "LONDON HOUSE 3"))).toEqual(expected);
  });

  it("sorts KAILASHA and RYHAN SQUARE C BLOCK in natural ascending order", () => {
    const kailasha = ["F1", "A10", "A2", "B1", "A1", "G1"];
    expect([...kailasha].sort((a, b) => compareUnitNumbers(a, b, "KAILASHA"))).toEqual([
      "A1",
      "A2",
      "A10",
      "B1",
      "F1",
      "G1",
    ]);

    const ryhanC = ["403", "102", "304", "101", "205", "506"];
    expect([...ryhanC].sort((a, b) => compareUnitNumbers(a, b, "RYHAN SQUARE C BLOCK"))).toEqual([
      "101",
      "102",
      "205",
      "304",
      "403",
      "506",
    ]);
  });
});
