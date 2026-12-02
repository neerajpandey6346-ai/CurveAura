// Renders a top and a bottom on a full-length photo through the configured
// try-on providers, without the database. Writes a before/after image.
//
//   npx tsx --conditions=react-server --env-file=.env.local scripts/tryon-check.mts <person> <top> <bottom> <out.png>
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { generateTryOn } from "@/lib/tryon";

const [personPath, topPath, bottomPath, outPath = "tryon-check.png"] = process.argv.slice(2);
if (!personPath || !topPath || !bottomPath) throw new Error("usage: tryon-check.mts <person> <top> <bottom> [out.png]");
const blob = (path: string) => new Blob([new Uint8Array(readFileSync(path))]);
const started = Date.now();
const seconds = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
try {
  const result = await generateTryOn(blob(personPath), [
    { image: blob(topPath), category: "top", description: "top" },
    { image: blob(bottomPath), category: "bottom", description: "bottom" },
  ]);
  const after = await sharp(Buffer.from(await result.image.arrayBuffer())).resize({ height: 900 }).toBuffer();
  const before = await sharp(readFileSync(personPath)).rotate().resize({ height: 900 }).toBuffer();
  const [wb, wa] = [(await sharp(before).metadata()).width!, (await sharp(after).metadata()).width!];
  await sharp({ create: { width: wb + wa + 10, height: 900, channels: 3, background: "#ffffff" } })
    .composite([{ input: before, left: 0, top: 0 }, { input: after, left: wb + 10, top: 0 }])
    .png()
    .toFile(outPath);
  console.log(`OK ${result.provider}: rendered ${result.rendered} of 2 pieces in ${seconds()} -> ${outPath}`);
} catch (err) {
  console.log(`FAIL after ${seconds()}: ${(err as Error).message}`);
  process.exitCode = 1;
}
