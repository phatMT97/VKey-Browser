// SPDX-License-Identifier: GPL-3.0-only
// The UI language is a user setting rather than the browser locale: most
// people typing Vietnamese run an English browser, so chrome.i18n would pick
// the wrong language for them.
(function (root) {
  "use strict";

  const LANGUAGES = Object.freeze(["vi", "en"]);
  const DEFAULT_LANGUAGE = "vi";

  const MESSAGES = {
    vi: {
      internalPage: "Trang nội bộ trình duyệt",
      masterTitle: "Bật điều hướng theo website",
      masterHintPopup: "Tắt để tạm dùng VKey như bình thường",
      masterHintOptions: "Tắt để giữ rule nhưng tạm trả toàn quyền điều khiển cho VKey",
      connecting: "Đang kết nối VKey…",
      connected: "Đã kết nối VKey",
      disconnected: "Chưa kết nối VKeyBrowserHost",
      rejected: "VKey từ chối context: $1",
      statusUnavailable: "Không đọc được trạng thái kết nối",
      scopeLabel: "Áp dụng cho",
      routeDefault: "Tự nhớ V/E theo hotkey",
      routeEnglish: "Luôn gõ English (hard)",
      routeTsf: "TSF tương thích (hard)",
      inheritedFrom: "Đang theo rule của $1.",
      exceptionAt: "Ngoại lệ: $1 không theo rule của tên miền cha.",
      hardEnglishWins: "Rule hard English đang được ưu tiên.",
      rememberedNone: "Chưa có trạng thái V/E cho website này.",
      rememberedDefault: "Chưa nhớ V/E cho website này, đang dùng mặc định: $1",
      modeLegend: "V/E của website này",
      modeVietnamese: "Vietnamese",
      modeEnglish: "English",
      forgetSite: "Quên V/E của website này",
      forgotSite: "Đã quên trạng thái V/E",
      paused: "Đang tạm dừng",
      enabledStatus: "Đã bật",
      ruleRemoved: "Đã bỏ rule hard",
      ruleSaved: "Đã lưu rule hard cho $1",
      exceptionSaved: "Đã thêm ngoại lệ cho $1",
      manageAll: "Quản lý tất cả tên miền",
      actionFailed: "Không thực hiện được: $1",
      updateAvailable: "Có bản mới $1 — tải trên GitHub",

      optionsTitle: "VKey Browser — Tên miền",
      optionsHeading: "Điều hướng theo tên miền",
      optionsLede: "V/E được tự nhớ theo hotkey. Rule cấu hình bên dưới là hard override và áp dụng cho cả tên miền con; English khóa E, còn TSF cố định engine tương thích cho website.",
      hostnamePlaceholder: "example.com hoặc dán URL",
      hostnameLabel: "Tên miền cần thêm",
      routeLabel: "Chế độ",
      optionEnglish: "English (hard)",
      optionTsf: "TSF tương thích (hard)",
      optionException: "Tự nhớ V/E (ngoại lệ)",
      add: "Thêm",
      invalidHostname: "Tên miền không hợp lệ",
      saved: "Đã lưu $1",
      updated: "Đã cập nhật $1",
      removed: "Đã xóa $1",
      remove: "Xóa",
      routeFor: "Chế độ cho $1",
      removeFor: "Xóa rule của $1",
      noRules: "Chưa có quy tắc nào.",
      noMatches: "Không có tên miền nào khớp.",
      searchPlaceholder: "Tìm tên miền…",
      sectionLearned: "V/E đã nhớ",
      noLearned: "Chưa nhớ website nào.",
      modeFor: "V/E của $1",
      forget: "Quên",
      forgetFor: "Quên V/E của $1",
      forgotten: "Đã quên V/E của $1",
      sectionBackup: "Sao lưu",
      exportRules: "Xuất rule (JSON)",
      importRules: "Nhập rule (JSON)",
      exported: "Đã xuất $1 rule",
      imported: "Đã nhập $1 rule",
      importInvalid: "File không hợp lệ",
      sectionSettings: "Tùy chọn",
      defaultModeLabel: "Website chưa nhớ V/E",
      defaultModeKeep: "Giữ trạng thái hiện tại",
      persistTitle: "Giữ trạng thái V/E đã học sau khi restart",
      persistHint: "Mặc định trạng thái chỉ nằm trong phiên browser",
      syncTitle: "Đồng bộ rule qua tài khoản browser",
      syncHint: "Dùng storage.sync; trạng thái V/E đã học không bao giờ được đồng bộ",
      syncError: "Không đồng bộ được: $1",
      forgetAll: "Quên tất cả trạng thái V/E đã nhớ",
      forgotAll: "Đã quên toàn bộ trạng thái V/E",
      languageLabel: "Ngôn ngữ",
      shortcutHint: "Phím tắt xoay vòng rule của website hiện tại: $1. Đổi phím tại trang phím tắt extension của browser.",
      shortcutUnset: "chưa gán",
      asideNote: "Trạng thái V/E học từ hotkey tự xóa khi đóng/restart browser, trừ khi bật tùy chọn giữ lại. Rule hard luôn được giữ cho lần mở sau.",

      titleNone: "VKey Browser",
      titleOff: "VKey Browser — đang tạm dừng",
      titleHardEnglish: "VKey Browser — $1: English (hard)",
      titleTsf: "VKey Browser — $1: TSF tương thích (hard)",
      titleVietnamese: "VKey Browser — $1: đang nhớ Vietnamese",
      titleEnglish: "VKey Browser — $1: đang nhớ English"
    },
    en: {
      internalPage: "Browser internal page",
      masterTitle: "Per-site routing",
      masterHintPopup: "Turn off to use VKey as usual for now",
      masterHintOptions: "Turn off to keep your rules but hand control back to VKey",
      connecting: "Connecting to VKey…",
      connected: "Connected to VKey",
      disconnected: "VKeyBrowserHost is not connected",
      rejected: "VKey rejected the context: $1",
      statusUnavailable: "Could not read the connection status",
      scopeLabel: "Apply to",
      routeDefault: "Remember V/E from the hotkey",
      routeEnglish: "Always English (hard)",
      routeTsf: "TSF compatibility (hard)",
      inheritedFrom: "Following the rule set for $1.",
      exceptionAt: "Exception: $1 does not follow its parent domain's rule.",
      hardEnglishWins: "The hard English rule takes priority.",
      rememberedNone: "No V/E state remembered for this site yet.",
      rememberedDefault: "Nothing remembered for this site; using the default: $1",
      modeLegend: "V/E for this site",
      modeVietnamese: "Vietnamese",
      modeEnglish: "English",
      forgetSite: "Forget V/E for this site",
      forgotSite: "V/E state forgotten",
      paused: "Paused",
      enabledStatus: "Enabled",
      ruleRemoved: "Hard rule removed",
      ruleSaved: "Hard rule saved for $1",
      exceptionSaved: "Exception added for $1",
      manageAll: "Manage all domains",
      actionFailed: "That did not work: $1",
      updateAvailable: "Version $1 is available — get it on GitHub",

      optionsTitle: "VKey Browser — Domains",
      optionsHeading: "Per-domain routing",
      optionsLede: "V/E is remembered from the hotkey. The rules below are hard overrides and also cover subdomains; English locks E, and TSF pins the compatibility engine for the site.",
      hostnamePlaceholder: "example.com or paste a URL",
      hostnameLabel: "Domain to add",
      routeLabel: "Mode",
      optionEnglish: "English (hard)",
      optionTsf: "TSF compatibility (hard)",
      optionException: "Remember V/E (exception)",
      add: "Add",
      invalidHostname: "Invalid domain",
      saved: "Saved $1",
      updated: "Updated $1",
      removed: "Removed $1",
      remove: "Remove",
      routeFor: "Mode for $1",
      removeFor: "Remove the rule for $1",
      noRules: "No rules yet.",
      noMatches: "No domains match.",
      searchPlaceholder: "Search domains…",
      sectionLearned: "Remembered V/E",
      noLearned: "No websites remembered yet.",
      modeFor: "V/E for $1",
      forget: "Forget",
      forgetFor: "Forget V/E for $1",
      forgotten: "V/E forgotten for $1",
      sectionBackup: "Backup",
      exportRules: "Export rules (JSON)",
      importRules: "Import rules (JSON)",
      exported: "Exported $1 rule(s)",
      imported: "Imported $1 rule(s)",
      importInvalid: "Invalid file",
      sectionSettings: "Settings",
      defaultModeLabel: "Sites with no remembered V/E",
      defaultModeKeep: "Keep the current state",
      persistTitle: "Keep learned V/E states after a restart",
      persistHint: "By default they only last for the browser session",
      syncTitle: "Sync rules through the browser account",
      syncHint: "Uses storage.sync; learned V/E states are never synced",
      syncError: "Sync failed: $1",
      forgetAll: "Forget all remembered V/E states",
      forgotAll: "All V/E states forgotten",
      languageLabel: "Language",
      shortcutHint: "Shortcut to cycle the rule for the current site: $1. Change it on the browser's extension shortcuts page.",
      shortcutUnset: "not assigned",
      asideNote: "V/E states learned from the hotkey are cleared when the browser closes or restarts, unless you choose to keep them. Hard rules always persist.",

      titleNone: "VKey Browser",
      titleOff: "VKey Browser — paused",
      titleHardEnglish: "VKey Browser — $1: English (hard)",
      titleTsf: "VKey Browser — $1: TSF compatibility (hard)",
      titleVietnamese: "VKey Browser — $1: remembering Vietnamese",
      titleEnglish: "VKey Browser — $1: remembering English"
    }
  };

  function normalizeLanguage(value) {
    return LANGUAGES.includes(value) ? value : DEFAULT_LANGUAGE;
  }

  function t(language, key, substitutions) {
    const table = MESSAGES[normalizeLanguage(language)];
    const template = Object.prototype.hasOwnProperty.call(table, key)
      ? table[key]
      : MESSAGES[DEFAULT_LANGUAGE][key];
    if (typeof template !== "string") return key;
    const values = Array.isArray(substitutions) ? substitutions : [];
    return template.replace(/\$(\d)/g, (_match, index) => {
      const value = values[Number(index) - 1];
      return value === undefined || value === null ? "" : String(value);
    });
  }

  // Fills every element that names a message: data-i18n sets the text, and
  // data-i18n-placeholder / -aria-label / -title set that attribute.
  function apply(doc, language) {
    const lang = normalizeLanguage(language);
    doc.documentElement.lang = lang;
    for (const element of doc.querySelectorAll("[data-i18n]")) {
      element.textContent = t(lang, element.dataset.i18n);
    }
    for (const attribute of ["placeholder", "aria-label", "title"]) {
      const source = `data-i18n-${attribute}`;
      for (const element of doc.querySelectorAll(`[${source}]`)) {
        element.setAttribute(attribute, t(lang, element.getAttribute(source)));
      }
    }
  }

  const api = { LANGUAGES, DEFAULT_LANGUAGE, MESSAGES, normalizeLanguage, t, apply };
  root.VKeyI18n = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
