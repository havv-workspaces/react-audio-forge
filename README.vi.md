# react-audio-forge

[English](README.md)

Ứng dụng web của audio-forge: công cụ âm thanh chạy trong trình duyệt; tệp không rời khỏi máy.

Trạng thái: mới bắt đầu. Đã có khung giao diện; chưa chuyển đổi và chưa tách giọng.

Cần Node 22.18 trở lên, pnpm 12, thư viện dùng chung riêng tư ở `../../shared`, và repo Rust ở `../../../rust/apps/audio-forge` đã build gói wasm.

```sh
pnpm install --ignore-workspace
pnpm dev      # http://localhost:5190
pnpm test
pnpm e2e      # Microsoft Edge
```

MIT, Copyright Vu Van Ha.
