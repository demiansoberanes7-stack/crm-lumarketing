import { describe, expect, it } from "vitest";
import { insertByTime } from "@/lib/message-order";

const at = (id: string, second: number) => ({ id, createdAt: new Date(1_800_000_000_000 + second * 1000).toISOString() });
const ids = (list: { id: string }[]) => list.map((m) => m.id).join("");

describe("insertByTime", () => {
  const thread = [at("a", 1), at("b", 5)];
  it("pone el atrasado en su lugar y el nuevo al final", () => {
    expect(ids(insertByTime(thread, at("c", 3)))).toBe("acb");
    expect(ids(insertByTime(thread, at("c", 9)))).toBe("abc");
    expect(ids(insertByTime(thread, at("c", 5)))).toBe("abc");
    expect(ids(insertByTime([], at("c", 5)))).toBe("c");
  });
  it("no repite un mensaje", () => {
    expect(insertByTime(thread, at("a", 9))).toBe(thread);
  });
});
