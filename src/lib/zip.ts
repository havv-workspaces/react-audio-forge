import { Zip, ZipPassThrough } from "fflate";

/** A plain ZIP counts in 32 bits (the writer emits no ZIP64), less room for its directory. */
export const MAX_ZIP_BYTES = 4 * 1024 ** 3 - 64 * 1024 ** 2;

/** Stores the files uncompressed, reading each in pieces. Names must already be distinct. */
export async function zipBlobs(files: { name: string; blob: Blob }[]): Promise<Blob> {
  if (files.reduce((n, f) => n + f.blob.size, 0) > MAX_ZIP_BYTES) throw new Error("zip_too_large");
  const parts: Blob[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    // wrapped at once, so the archive is not held on the JavaScript heap
    else parts.push(new Blob([chunk as BlobPart]));
  });
  for (const { name, blob } of files) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    const reader = blob.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      entry.push(value);
    }
    entry.push(new Uint8Array(), true);
  }
  zip.end();
  if (failure) throw failure;
  return new Blob(parts, { type: "application/zip" });
}
