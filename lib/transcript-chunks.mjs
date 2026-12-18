export function splitTranscript(text, size = 1500, overlap = 200) {
  if (!Number.isInteger(size) || !Number.isInteger(overlap) || size <= 0 || overlap < 0 || overlap >= size) {
    throw new Error("Invalid transcript chunk size or overlap.");
  }
  const characters = Array.from(text);
  const chunks = [];
  for (let start = 0; start < characters.length; start += size - overlap) {
    const chunk = characters.slice(start, start + size).join("").trim();
    if (chunk) chunks.push(chunk);
    if (start + size >= characters.length) break;
  }
  return chunks;
}
