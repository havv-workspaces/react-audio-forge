import { createTranslator, readChoice, writeChoice, type Translate as SharedTranslate } from "@workspaces/shared";

export type Lang = "en" | "vi";
export const LANG_KEY = "lang";
const LANGS = ["en", "vi"] as const;

const en = {
  "app.name": "audio-forge",
  "app.tagline": "Convert audio in your browser",
  "privacy": "Audio never leaves your device.",
  "rights": "Only process audio you have the right to use",
  "nav.tools": "Tools",
  "nav.tool.image": "Image",
  "nav.tool.audio": "Audio",
  "nav.language": "Language",
  "nav.tabs": "Mode",
  "theme.toLight": "Switch to light theme",
  "theme.toDark": "Switch to dark theme",
  "tab.convert": "Convert audio",
  "tab.stems": "Split stems",
  "stems.soon": "Coming soon",
  "drop.title": "Drop audio or video files here, or click to choose",
  "drop.hint": "Up to 1 GB each.",
  "drop.active": "Release to add the files",
  "row.remove": "Remove {name}",
  "row.probing": "Reading…",
  "channels.mono": "mono",
  "channels.stereo": "stereo",
  "channels.many": "{n} ch",
  "error.too_large": "This file is larger than 1 GB.",
  "error.too_long": "This audio is longer than 3 hours.",
  "error.unknown_format": "Unknown format: not an audio or video file we can read.",
  "error.unsupported": "This kind of file is not supported.",
  "error.corrupt": "The file is damaged or incomplete.",
  "error.no_audio": "No audio track we can read.",
  "error.bad_options": "These options do not fit this file.",
  "error.encode_failed": "The output could not be written.",
  "error.cancelled": "Cancelled.",
  "error.worker_crashed": "Reading this file failed.",
  "pwa.updated": "A new version is ready. Reload the page to use it.",
};

export type Key = keyof typeof en;

const vi: Record<Key, string> = {
  "app.name": "audio-forge",
  "app.tagline": "Chuyển đổi âm thanh ngay trong trình duyệt",
  "privacy": "Âm thanh không rời khỏi máy của bạn.",
  "rights": "Chỉ xử lý âm thanh bạn có quyền sử dụng",
  "nav.tools": "Công cụ",
  "nav.tool.image": "Ảnh",
  "nav.tool.audio": "Âm thanh",
  "nav.language": "Ngôn ngữ",
  "nav.tabs": "Chế độ",
  "theme.toLight": "Chuyển sang giao diện sáng",
  "theme.toDark": "Chuyển sang giao diện tối",
  "tab.convert": "Chuyển đổi",
  "tab.stems": "Tách giọng và nhạc",
  "stems.soon": "Sắp có",
  "drop.title": "Thả tệp âm thanh hoặc video vào đây, hoặc bấm để chọn",
  "drop.hint": "Tối đa 1 GB mỗi tệp.",
  "drop.active": "Thả ra để thêm tệp",
  "row.remove": "Gỡ {name}",
  "row.probing": "Đang đọc…",
  "channels.mono": "mono",
  "channels.stereo": "stereo",
  "channels.many": "{n} kênh",
  "error.too_large": "Tệp lớn hơn 1 GB.",
  "error.too_long": "Âm thanh dài hơn 3 giờ.",
  "error.unknown_format": "Không nhận ra định dạng: không phải tệp âm thanh hay video đọc được.",
  "error.unsupported": "Loại tệp này chưa được hỗ trợ.",
  "error.corrupt": "Tệp bị hỏng hoặc thiếu dữ liệu.",
  "error.no_audio": "Không có rãnh tiếng nào đọc được.",
  "error.bad_options": "Tuỳ chọn không phù hợp với tệp này.",
  "error.encode_failed": "Không ghi được tệp kết quả.",
  "error.cancelled": "Đã huỷ.",
  "error.worker_crashed": "Đọc tệp này bị lỗi.",
  "pwa.updated": "Đã có bản mới. Tải lại trang để dùng.",
};

export const dictionaries: Record<Lang, Record<Key, string>> = { en, vi };
export type Translate = SharedTranslate<Key>;
export const makeT = createTranslator<Lang, Key>(dictionaries);

export const detectLang = (): Lang => readChoice(LANG_KEY, LANGS) ?? "en";
export const saveLang = (lang: Lang): void => void writeChoice(LANG_KEY, lang);
