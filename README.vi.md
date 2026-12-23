# react-audio-forge

[English](README.md)

Ứng dụng web của audio-forge: công cụ âm thanh chạy trong trình duyệt; tệp không rời khỏi máy.

Thứ duy nhất được gửi là bộ đếm ẩn danh cho mỗi lần chuyển đổi hoặc tách xong hay lỗi: định dạng nguồn, định dạng đích (hoặc `stems2`/`stems4`) và thành công hay không. Không có tên, dung lượng hay nội dung tệp; không gửi gì khi bật Do Not Track hoặc Global Privacy Control. Lần bị huỷ không được đếm.

Trạng thái: mới bắt đầu. Đã chuyển đổi sang WAV, FLAC, Opus và MP3, và tách một bài hát thành 2 phần (giọng hát, nhạc nền) hoặc 4 phần (giọng hát, trống, bass, phần còn lại).

Việc tách chạy HTDemucs (MIT) bằng ONNX Runtime ngay trong trình duyệt, trên GPU (WebGPU) hoặc, trên máy tính, bằng CPU. Lần tách đầu tải mô hình (khoảng 153 MB) từ chính trang này và giữ trên máy. Mỗi lần một bài, dài tối đa 20 phút; tới 10 phút thì còn nghe thử được tại chỗ với solo và tắt tiếng. Về mô hình: [docs/models.md](docs/models.md).

Có ba giao diện đổi qua lại (Đĩa than, Tai nghe, Sổ tay), cùng một bộ điều khiển: mã nằm trong `src/skins/`, mỗi giao diện một thư mục. Đổi giao diện vẫn giữ các tệp, tuỳ chọn và việc đang chuyển đổi. Font và hình được tự host.

MP3 do LAME (GNU LGPL) ghi, là tệp wasm riêng chỉ tải khi xuất MP3; xem `public/licenses/lame.txt`.

Cần Node 22.18 trở lên, pnpm 12, thư viện dùng chung riêng tư ở `../../shared`, và repo Rust ở `../../../rust/apps/audio-forge` đã build cả hai phần wasm: gói wasm-pack và `wasm-mp3` (cần wasi-sdk; xem README của nó).

Sản phẩm Rust được `pnpm forge:fetch` đặt vào `vendor/`. `forge.version` cho biết lấy từ đâu: `local` chép bản build của repo Rust (cả Worker, nếu đã build bằng `worker-build --release crates/worker`); tag phát hành như `v0.1.0` thì tải Release đó, sau khi `pnpm forge:fetch --pin` đã ghi mã băm vào `forge.sha256`. Với bản phát hành, bạn tự chạy `pnpm forge:fetch`.

```sh
pnpm install --ignore-workspace --allow-build "esbuild,workerd,!protobufjs"
pnpm dev      # http://localhost:5190
pnpm test
pnpm e2e      # Microsoft Edge
```

Kiểm thử với Worker và header thật, và cách deploy: [docs/deploy.md](docs/deploy.md) (tiếng Anh).

MIT, Copyright Vu Van Ha.
