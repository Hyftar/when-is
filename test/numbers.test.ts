import { describe, expect, it } from "vitest";
import { isNumberToken, parseNumber, parseOrdinal, readNumber, readOrdinal } from "../src/lib/numbers";

describe("parseNumber", () => {
  it.each([
    ["0", 0],
    ["3", 3],
    ["42", 42],
    ["1.5", 1.5],
    ["one", 1],
    ["two", 2],
    ["Twelve", 12],
    ["nineteen", 19],
    ["twenty", 20],
    ["twenty-one", 21],
    ["twenty one", 21],
    ["ninety nine", 99],
    ["a", 1],
    ["an", 1],
    ["a couple", 2],
    ["a couple of", 2],
    ["couple", 2],
    ["a few", 3],
    ["few", 3],
    ["a dozen", 12],
    ["one hundred", 100],
    ["a hundred", 100],
    ["one hundred and five", 105],
    ["two thousand twenty six", 2026],
  ])("%s -> %d", (text, value) => {
    expect(parseNumber(text)).toBe(value);
  });

  it.each(["", "   ", "friday", "one two", "twenty thirty", "abc"])("rejects %j", (text) => {
    expect(parseNumber(text)).toBeUndefined();
  });
});

describe("readNumber", () => {
  it("reads greedily and reports the end index", () => {
    expect(readNumber(["twenty", "one", "days"], 0)).toEqual({ value: 21, end: 2 });
    expect(readNumber(["a", "couple", "of", "weeks"], 0)).toEqual({ value: 2, end: 3 });
    expect(readNumber(["a", "few", "days"], 0)).toEqual({ value: 3, end: 2 });
    expect(readNumber(["a", "week"], 0)).toEqual({ value: 1, end: 1 });
    expect(readNumber(["in", "3", "days"], 1)).toEqual({ value: 3, end: 2 });
  });

  it("does not run two small numbers together", () => {
    expect(readNumber(["one", "two"], 0)).toEqual({ value: 1, end: 1 });
    expect(readNumber(["twenty", "twelve"], 0)).toEqual({ value: 20, end: 1 });
  });

  it("returns undefined when no number starts at the index", () => {
    expect(readNumber(["days"], 0)).toBeUndefined();
    expect(readNumber([], 0)).toBeUndefined();
    expect(readNumber(["two"], 5)).toBeUndefined();
  });

  it("handles 'and' only after a scale word", () => {
    expect(readNumber(["one", "hundred", "and", "twenty", "days"], 0)).toEqual({ value: 120, end: 4 });
    expect(readNumber(["two", "and", "three"], 0)).toEqual({ value: 2, end: 1 });
  });
});

describe("ordinals", () => {
  it.each([
    ["1st", 1],
    ["2nd", 2],
    ["3rd", 3],
    ["4th", 4],
    ["21st", 21],
    ["31st", 31],
    ["first", 1],
    ["second", 2],
    ["third", 3],
    ["fifth", 5],
    ["twelfth", 12],
    ["twentieth", 20],
    ["twenty-first", 21],
    ["thirty-first", 31],
    ["Second", 2],
  ])("%s -> %d", (text, value) => {
    expect(parseOrdinal(text)).toBe(value);
  });

  it("rejects non-ordinals", () => {
    expect(parseOrdinal("two")).toBeUndefined();
    expect(parseOrdinal("friday")).toBeUndefined();
    expect(parseOrdinal("twenty-two")).toBeUndefined();
  });

  it("reads two-token ordinals", () => {
    expect(readOrdinal(["twenty", "first", "of"], 0)).toEqual({ value: 21, end: 2 });
    expect(readOrdinal(["3rd"], 0)).toEqual({ value: 3, end: 1 });
    expect(readOrdinal(["monday"], 0)).toBeUndefined();
  });

  it("isNumberToken recognises cardinals and ordinals", () => {
    expect(isNumberToken("twenty-one")).toBe(true);
    expect(isNumberToken("twenty-first")).toBe(true);
    expect(isNumberToken("mid-december")).toBe(false);
  });
});
