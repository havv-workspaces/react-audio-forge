/// <reference lib="webworker" />
// One job at a time. The file is read in the pieces the wasm asks for; it is never loaded whole.
import init, { probe } from "../../vendor/wasm/audio_forge_wasm.js";
import { toCode, type Request, type Response } from "./types";

const ready = init();
const post = (r: Response) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(r);

self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, file } = e.data;
  try {
    await ready;
    const reader = new FileReaderSync();
    const read = (offset: number, len: number) => new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + len)));
    post({ id, kind: "probe", ok: true, info: probe(file.size, read) });
  } catch (error) {
    post({ id, ok: false, code: toCode(error) });
  }
};
