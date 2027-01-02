/**
 * Returns the UTF-8 byte length of `text` without allocating an encoded buffer.
 * Matches `TextEncoder.encode(text).byteLength`, including unpaired UTF-16
 * surrogates (replaced with U+FFFD, 3 bytes).
 */
export function measureUtf8Bytes(text: string | undefined): number {
  if (!text) return 0;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes++;
      continue;
    }
    if (code < 0x800) {
      bytes += 2;
      continue;
    }
    if (isSurrogatePairAt(text, i)) {
      bytes += 4;
      i++;
      continue;
    }
    bytes += 3;
  }
  return bytes;
}

function isSurrogatePairAt(text: string, index: number): boolean {
  const code = text.charCodeAt(index);
  if (code < 0xd800 || code > 0xdbff || index + 1 >= text.length) return false;
  const next = text.charCodeAt(index + 1);
  return next >= 0xdc00 && next <= 0xdfff;
}
