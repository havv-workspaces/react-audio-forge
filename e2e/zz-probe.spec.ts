// TEMPORARY: what WebKit's own Opus decoder accepts, without the app's Ogg and wasm stages.
import { test } from "@playwright/test";

test("probe the browser's Opus decoder", async ({ page }) => {
  await page.goto("/");
  const report = await page.evaluate(async () => {
    if (typeof AudioEncoder === "undefined" || typeof AudioDecoder === "undefined") return "no WebCodecs audio";
    const base = { codec: "opus", sampleRate: 48_000, numberOfChannels: 2 };
    const encode = async () => {
      const packets: Uint8Array<ArrayBuffer>[] = [];
      const durations = new Set<number | null>();
      let head: Uint8Array<ArrayBuffer> | undefined;
      const encoder = new AudioEncoder({
        output(chunk, meta) {
          const d = meta?.decoderConfig?.description;
          if (d) head = Uint8Array.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d));
          const bytes = new Uint8Array(chunk.byteLength);
          chunk.copyTo(bytes);
          packets.push(bytes);
          durations.add(chunk.duration);
        },
        error: (e) => console.log(e.message),
      });
      encoder.configure({ ...base, bitrate: 128_000 });
      for (let i = 0; i < 10; i++) {
        const data = new AudioData({ format: "f32", sampleRate: 48_000, numberOfChannels: 2, numberOfFrames: 4800, timestamp: i * 100_000, data: new Float32Array(9600) });
        encoder.encode(data);
        data.close();
      }
      await encoder.flush();
      return { packets, durations: [...durations], head };
    };
    const decode = async (name: string, config: AudioDecoderConfig, packets: Uint8Array<ArrayBuffer>[]) => {
      let outputs = 0;
      let frames = 0;
      let failure = "";
      const supported = (await AudioDecoder.isConfigSupported(config)).supported;
      const decoder = new AudioDecoder({
        output: (d) => {
          outputs++;
          frames += d.numberOfFrames;
          d.close();
        },
        error: (e) => (failure ||= `${e.name}: ${e.message}`),
      });
      try {
        decoder.configure(config);
        packets.forEach((data, i) => decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: i * 20_000, data })));
        await decoder.flush();
      } catch (e) {
        failure ||= `thrown ${e}`;
      }
      return `${name}: supported=${supported} packets=${packets.length} outputs=${outputs} frames=${frames} ${failure || "ok"}`;
    };
    const { packets, durations, head } = await encode();
    const silent = Array.from({ length: 10 }, () => new Uint8Array([0xfc, 0xff, 0xfe]));
    const lines = [`encoder: packets=${packets.length} durations=${durations} head=${head ? [...head] : "none"} first=${[...packets[0]!.slice(0, 6)]}`];
    lines.push(await decode("own packets", base, packets));
    if (head) lines.push(await decode("own packets + description", { ...base, description: head }, packets));
    lines.push(await decode("own packets without the first", base, packets.slice(1)));
    lines.push(await decode("first packet only", base, packets.slice(0, 1)));
    lines.push(await decode("3-byte silence", base, silent));
    const made = new Uint8Array([79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0]);
    lines.push(await decode("3-byte silence + description", { ...base, description: made }, silent));
    return lines.join("\n");
  });
  console.log(report);
});
