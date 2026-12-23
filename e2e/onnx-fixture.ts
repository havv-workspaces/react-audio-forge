// A tiny stand-in for HTDemucs built byte by byte (no model file is committed, nothing is downloaded): enough to
// drive the real workers and the real ONNX Runtime.
import { createHash } from "node:crypto";

const varint = (n: number): number[] => {
  const out: number[] = [];
  let v = n;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
};
const tag = (field: number, wire: number) => varint((field << 3) | wire);
const str = (field: number, s: string) => [...tag(field, 2), ...varint(Buffer.byteLength(s)), ...Buffer.from(s)];
const msg = (field: number, body: number[]) => [...tag(field, 2), ...varint(body.length), ...body];
const int = (field: number, n: number) => [...tag(field, 0), ...varint(n)];

function valueInfo(name: string, dims: number[]): number[] {
  const shape = dims.flatMap((d) => msg(1, int(1, d)));
  const tensorType = [...int(1, 1) /* float */, ...msg(2, shape)];
  return [...str(1, name), ...msg(2, msg(1, tensorType))];
}

const SEGMENT = 343_980;

/** `mix [1,2,SEGMENT]` times 0.1, 0.2, 0.3, 0.4 -> `stems [1,4,2,SEGMENT]`: drums, bass, other, vocals. */
export function stemsFixture(): Uint8Array {
  const gains = [...Buffer.from(new Float32Array([0.1, 0.2, 0.3, 0.4]).buffer)];
  const initializer = msg(5, [...int(1, 1), ...int(1, 4), ...int(1, 1), ...int(1, 1), ...int(2, 1), ...str(8, "gains"), ...msg(9, gains)]);
  const node = msg(1, [...str(1, "mix"), ...str(1, "gains"), ...str(2, "stems"), ...str(3, "split"), ...str(4, "Mul")]);
  const graph = [...node, ...str(2, "htdemucs"), ...initializer, ...msg(11, valueInfo("mix", [1, 2, SEGMENT])), ...msg(12, valueInfo("stems", [1, 4, 2, SEGMENT]))];
  return Uint8Array.from([...int(1, 8) /* ir_version */, ...msg(8, [...str(1, ""), ...int(2, 13)]) /* opset 13 */, ...msg(7, graph)]);
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** The files the app fetches for one model: a manifest and its parts, content-addressed like the real ones. */
export function modelFiles(id: string, bytes: Uint8Array, count = 1): { manifest: string; parts: { path: string; body: Uint8Array }[] } {
  const size = Math.ceil(bytes.length / count);
  const parts = Array.from({ length: count }, (_, i) => {
    const body = bytes.subarray(i * size, (i + 1) * size);
    return { file: `p/${id}.${sha256(body).slice(0, 8)}.part${i}`, sha256: sha256(body), body };
  });
  const manifest = JSON.stringify({ id, feature: "stems", sha256: sha256(bytes), bytes: bytes.length, license: "MIT", parts: parts.map((p) => ({ file: p.file, sha256: p.sha256, bytes: p.body.length })) });
  return { manifest, parts: parts.map((p) => ({ path: `/models/${id}/${p.file}`, body: p.body })) };
}
