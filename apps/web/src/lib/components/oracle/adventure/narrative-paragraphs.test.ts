import { describe, expect, it } from "vitest";
import {
  formatNarrativeParagraphs,
  hasAuthoredStructure,
  hasBalancedQuotes,
  isSafeSentenceEnd,
  normalizeNarrativeWhitespace,
} from "./narrative-paragraphs.js";

function tokens(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

describe("normalizeNarrativeWhitespace", () => {
  it("normalizes CRLF and collapses excessive blank lines without losing single breaks", () => {
    const raw = "  Line one.\r\nLine two.\r\n\r\n\r\n\r\nParagraph two.  ";
    expect(normalizeNarrativeWhitespace(raw)).toBe(
      "Line one.\nLine two.\n\nParagraph two.",
    );
  });
});

describe("hasAuthoredStructure", () => {
  it("detects blank-line breaks and supported Markdown blocks", () => {
    expect(hasAuthoredStructure("One.\n\nTwo.")).toBe(true);
    expect(hasAuthoredStructure("# Heading\nBody")).toBe(true);
    expect(hasAuthoredStructure("- First item\n- Second item")).toBe(true);
    expect(hasAuthoredStructure("1. Step one\n2. Step two")).toBe(true);
    expect(hasAuthoredStructure("> A quoted omen.")).toBe(true);
    expect(hasAuthoredStructure("```\ncode\n```")).toBe(true);
    expect(hasAuthoredStructure("Plain single block.")).toBe(false);
  });
});

describe("hasBalancedQuotes", () => {
  it("accepts balanced straight, curly, and guillemet quotes", () => {
    expect(hasBalancedQuotes('"One." “Two.” «Three.»')).toBe(true);
    expect(hasBalancedQuotes("The guard's cloak.")).toBe(true);
  });

  it("rejects unbalanced or mismatched quotes", () => {
    expect(hasBalancedQuotes('"Unclosed line')).toBe(false);
    expect(hasBalancedQuotes("“Missing close")).toBe(false);
    expect(hasBalancedQuotes("»Wrong order«")).toBe(false);
  });
});

describe("isSafeSentenceEnd", () => {
  it("excludes decimals, abbreviations, initials, and lowercase ellipsis continuations", () => {
    expect(isSafeSentenceEnd("It weighs 3.14 kg.", 11)).toBe(false);
    expect(isSafeSentenceEnd("Version 1.5 is ready.", 9)).toBe(false);
    expect(isSafeSentenceEnd("Ask Dr. Vane.", 6)).toBe(false);
    expect(isSafeSentenceEnd("Ask Mr. Hale.", 6)).toBe(false);
    expect(isSafeSentenceEnd("Sgt. Orla waited.", 3)).toBe(false);
    expect(isSafeSentenceEnd("Bring rope, e.g. hemp.", 13)).toBe(false);
    expect(isSafeSentenceEnd("Written by J. K. Rowan.", 12)).toBe(false);
    expect(isSafeSentenceEnd("From the U.S. office.", 12)).toBe(false);
    expect(isSafeSentenceEnd("Wait... then run.", 6)).toBe(false);
    expect(isSafeSentenceEnd("Wait… then run.", 4)).toBe(false);
    expect(isSafeSentenceEnd("Stop. Go now.", 4)).toBe(true);
    expect(isSafeSentenceEnd("雨が続いた。灯りが揺れた。", 5)).toBe(true);
  });
});

describe("formatNarrativeParagraphs", () => {
  it("returns empty array for empty or whitespace-only text", () => {
    expect(formatNarrativeParagraphs("")).toEqual([]);
    expect(formatNarrativeParagraphs("   \r\n\n  ")).toEqual([]);
  });

  it("honours authored blank-line paragraphs and Markdown lists intact", () => {
    const markdown =
      "Items on the desk:\n- Wax seal\n- Folded petition\n\nChoose one.";
    expect(formatNarrativeParagraphs(markdown)).toEqual([
      "Items on the desk:\n- Wax seal\n- Folded petition",
      "Choose one.",
    ]);
  });

  it("separates unambiguous dialogue in an unbroken market square block", () => {
    const straight =
      '"Bring the petition to the west gate before dusk," the guard says. He glances across the square at Ildra. "The sergeant signs the outer tally first." "And if the clerk is already inside?" the clerk calls back.';
    expect(formatNarrativeParagraphs(straight)).toEqual([
      '"Bring the petition to the west gate before dusk," the guard says. He glances across the square at Ildra.',
      '"The sergeant signs the outer tally first."',
      '"And if the clerk is already inside?" the clerk calls back.',
    ]);
    expect(tokens(formatNarrativeParagraphs(straight).join(" "))).toEqual(
      tokens(straight),
    );
  });

  it("handles curly quotes, guillemets, and explicit speaker labels", () => {
    const curly =
      "Rain hits the awning. “Hold the gate.” “Who gave the order?” Vane: “Nobody you know.”";
    expect(formatNarrativeParagraphs(curly)).toEqual([
      "Rain hits the awning.",
      "“Hold the gate.”",
      "“Who gave the order?”",
      "Vane: “Nobody you know.”",
    ]);

    const guillemets =
      "Vakten ser mot Ildra. «Vi går kl. 20.00.» «Sikker på det?»";
    expect(formatNarrativeParagraphs(guillemets)).toEqual([
      "Vakten ser mot Ildra.",
      "«Vi går kl. 20.00.»",
      "«Sikker på det?»",
    ]);
    expect(tokens(formatNarrativeParagraphs(guillemets).join(" "))).toEqual(
      tokens(guillemets),
    );
  });

  it("never splits inline quotes, short replies, or unbalanced quotes", () => {
    const inline = 'He called it "the ledger" and walked away.';
    expect(formatNarrativeParagraphs(inline)).toEqual([inline]);

    const short = '"The north gate closes at bell-fall," the guard replies.';
    expect(formatNarrativeParagraphs(short)).toEqual([short]);

    const unbalanced =
      'He taps the seal. "Bring the petition before dusk, and tell Ildra.';
    expect(formatNarrativeParagraphs(unbalanced)).toEqual([unbalanced]);
  });

  it("handles multilingual prose including accented Latin and CJK sentences", () => {
    const french =
      "Les pavés brillent après l'averse. « Montrez le laissez-passer. » « Le voici. »";
    expect(formatNarrativeParagraphs(french)).toEqual([
      "Les pavés brillent après l'averse.",
      "« Montrez le laissez-passer. »",
      "« Le voici. »",
    ]);

    const longCjk =
      "広場の石畳は冷たい雨に濡れて鈍く光っていた。塩を積んだ荷車のそばでは、イルドラが静かにこちらの様子をうかがっている。門番は蝋印の押された嘆願書を何度も裏返し、遠くの鐘楼へと視線を向けた。やがて書記が裁判所の階段からゆっくりと降りてきて、インクに染まった指先で紐付きの帳簿を押さえた。周囲の商人たちは声を潜め、次の一言を待っていた。空の雲はさらに厚くなり、広場の銅のランタンが風に揺れて長い影を落としていた。遠くで夕方の鐘が二度鳴り、見張りの兵が西門のカンヌキに手をかけた。石段の下に溜まった水たまりが、足音のたびに細かく波打っている。".repeat(
        2,
      );
    const cjkParts = formatNarrativeParagraphs(longCjk);
    expect(cjkParts.length).toBeGreaterThan(1);
    expect(cjkParts.join("")).toBe(longCjk);
  });

  it("splits exceptionally long unbroken prose only when not streaming", () => {
    const longProse =
      "Rain slicks the cobbles of the market square, turning the spilled salt around the wagons into pale twisting streaks. Under the canvas awning, a tarnished copper lantern swings slowly in the gusting wind and throws sharp shadows across the damp petition board. Dr. Vane arrives with a heavy satchel, pauses beside the fountain, and checks the wax seal stamped on parcel no. 14 before nodding toward the courthouse steps. The iron gate stands half open, revealing a narrow gravel yard lined with wet laurels and flickering braziers. Two clerks hurry past carrying ribboned ledgers tied tight against the rising mist.";

    const committed = formatNarrativeParagraphs(longProse);
    expect(committed.length).toBeGreaterThanOrEqual(2);
    expect(tokens(committed.join(" "))).toEqual(tokens(longProse));
    // Does not split on Dr. or no. abbreviations.
    expect(committed.some((p) => p.endsWith("Dr."))).toBe(false);
    expect(committed.some((p) => p.endsWith("no."))).toBe(false);

    // Streaming mode avoids last-resort length splitting to prevent flicker.
    expect(formatNarrativeParagraphs(longProse, { streaming: true })).toEqual([
      longProse,
    ]);
  });

  it("preserves exact word order and is idempotent across repeated calls", () => {
    const samples = [
      '"Hold." "Wait." She checks the lock weighing 3.14 kg. "Let\'s go."',
      "Short note with e.g. one decimal 2.5 and no breaks.",
      "Para one.\n\nPara two.\nStill para two.",
    ];
    for (const sample of samples) {
      const first = formatNarrativeParagraphs(sample);
      const second = formatNarrativeParagraphs(first.join("\n\n"));
      expect(second).toEqual(first);
      expect(tokens(first.join(" "))).toEqual(tokens(sample));
    }
  });
});
