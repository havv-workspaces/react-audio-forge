# react-audio-forge

[English](README.md)

Ứng dụng web của audio-forge: công cụ âm thanh chạy trong trình duyệt; tệp không rời khỏi máy.

Thứ duy nhất được gửi là bộ đếm ẩn danh cho mỗi lần chuyển đổi xong hoặc lỗi: định dạng nguồn, định dạng đích và thành công hay không. Không có tên, dung lượng hay nội dung tệp; không gửi gì khi bật Do Not Track hoặc Global Privacy Control. Lần chuyển đổi bị huỷ không được đếm.

Trạng thái: mới bắt đầu. Đã chuyển đổi sang WAV, FLAC, Opus và MP3; chưa tách giọng.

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
