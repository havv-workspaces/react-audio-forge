# react-audio-forge

[English](README.md)

Ứng dụng web của audio-forge: công cụ âm thanh chạy trong trình duyệt; tệp không rời khỏi máy.

Trạng thái: mới bắt đầu. Đã chuyển đổi sang WAV, FLAC, Opus và MP3; chưa tách giọng.

MP3 do LAME (GNU LGPL) ghi, là tệp wasm riêng chỉ tải khi xuất MP3; xem `public/licenses/lame.txt`.

Cần Node 22.18 trở lên, pnpm 12, thư viện dùng chung riêng tư ở `../../shared`, và repo Rust ở `../../../rust/apps/audio-forge` đã build cả hai phần wasm: gói wasm-pack và `wasm-mp3` (cần wasi-sdk; xem README của nó).

Sản phẩm Rust được `pnpm forge:fetch` đặt vào `vendor/`. `forge.version` cho biết lấy từ đâu: `local` chép bản build của repo Rust (cả Worker, nếu đã build bằng `worker-build --release crates/worker`); tag phát hành như `v0.1.0` thì tải Release đó, sau khi `pnpm forge:fetch --pin` đã ghi mã băm vào `forge.sha256`. Với bản phát hành, bạn tự chạy `pnpm forge:fetch`.

```sh
pnpm install --ignore-workspace
pnpm dev      # http://localhost:5190
pnpm test
pnpm e2e      # Microsoft Edge
```

MIT, Copyright Vu Van Ha.
