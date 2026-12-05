import { describe, expect, it } from "vitest";
import { compareUnitNumbers } from "../src/lib/units/unitOrder";

describe("Canonical Floor-Order Unit Sorting (B Square & Square A)", () => {
  it("sorts units as GF -> UG -> FF -> SF -> TF -> 4th -> 5th -> Shop", () => {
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

    const sorted = [...shuffled].sort(compareUnitNumbers);

    expect(sorted).toEqual([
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
    ]);
  });
});
