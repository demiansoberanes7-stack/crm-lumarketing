import { describe, expect, it } from "vitest";
import { rowIntent } from "@/lib/use-swipe-rows";

describe("renglón que se desliza para ver los datos", () => {
  it("espera a que el dedo se mueva", () => expect(rowIntent(-6, 3)).toBeNull());
  it("abre hacia la izquierda", () => expect(rowIntent(-30, 5)).toBe("slide"));
  it("deja pasar la lista hacia arriba o abajo y el gesto del menú", () => {
    expect(rowIntent(-8, 40)).toBe("ignore");
    expect(rowIntent(-30, 25)).toBe("ignore");
    expect(rowIntent(40, 2)).toBe("ignore");
  });
});
