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
      internalSite: "Tab mới & trang nội bộ",
      unsupportedNote: "VKey chưa nhận địa chỉ IPv6 và tên có dấu “_”, nên không đặt rule được ở đây. VKey vẫn gõ như bình thường.",
      masterTitle: "Bật điều hướng theo website",
      masterHintPopup: "Tắt để tạm dùng VKey như bình thường",
      masterHintOptions: "Tắt để giữ rule nhưng tạm trả toàn quyền điều khiển cho VKey",
      connecting: "Đang kết nối VKey…",
      connected: "Đã kết nối VKey",
      disconnected: "Chưa kết nối VKey",
      rejected: "VKey từ chối kết nối",
      statusUnavailable: "Extension không phản hồi",
      helpSetup: "Trong menu VKey, bật Tiện ích mở rộng → Hỗ trợ trình duyệt rồi quay lại đây. Cần VKey 4.4.0 trở lên.",
      helpRestart: "VKey không chạy được phần hỗ trợ trình duyệt. Trong menu VKey, tắt rồi bật lại Tiện ích mở rộng → Hỗ trợ trình duyệt.",
      helpForbidden: "VKey chỉ nhận extension có ID chính thức. Hãy cài lại extension từ trang Releases.",
      helpBrowser: "Bản VKey đang cài chưa hỗ trợ browser này. Hãy cập nhật VKey lên 4.4.1 trở lên.",
      helpUpdate: "VKey không hiểu dữ liệu extension gửi, thường do VKey cũ hơn extension. Hãy cập nhật VKey.",
      helpReload: "Nạp lại (Reload) extension trong trang quản lý extension của browser.",
      helpDetail: "Chi tiết: $1",
      helpLink: "Xem hướng dẫn",
      scopeLabel: "Áp dụng cho",
      routeDefault: "Tự nhớ V/E theo hotkey",
      routeEnglish: "Luôn gõ English (hard)",
      routeTsf: "TSF tương thích (hard)",
      tsfNote: "Cần bật “Dùng TSF cho ứng dụng” trong cài đặt VKey.",
      inheritedFrom: "Đang theo rule của $1.",
      exceptionAt: "Ngoại lệ: $1 không theo rule của tên miền cha.",
      hardEnglishWins: "Rule hard English đang được ưu tiên.",
      rememberedNone: "Chưa nhớ gì cho website này. Chọn ở trên hoặc nhấn hotkey VKey.",
      rememberedDefault: "Chưa nhớ gì cho website này, đang dùng mặc định: $1",
      rememberedInternal: "Extension chưa can thiệp ở đây. Chọn V/E hoặc một rule để áp dụng cho mọi tab mới, ví dụ English khi gõ địa chỉ.",
      modeLegend: "V/E của website này",
      modeLegendInternal: "V/E của các trang này",
      modeVietnamese: "Vietnamese",
      modeEnglish: "English",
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
      optionsLede: "V/E được tự nhớ theo hotkey. Rule hard bên dưới được ưu tiên hơn và áp dụng cho cả tên miền con.",
      sectionRules: "Rule hard",
      rulesHint: "English khóa E và bỏ qua hotkey. TSF dùng engine tương thích cho website bị dính hoặc lặp chữ.",
      hostnamePlaceholder: "example.com hoặc dán URL",
      hostnameLabel: "Tên miền cần thêm",
      internalHint: "Hay gõ địa chỉ ở tab mới? Có thể khóa English riêng cho tab mới và trang nội bộ của browser.",
      internalAdd: "Khóa English cho tab mới",
      routeLabel: "Chế độ",
      optionEnglish: "English (hard)",
      optionTsf: "TSF tương thích (hard)",
      optionException: "Tự nhớ V/E (ngoại lệ)",
      add: "Thêm",
      invalidHostname: "Tên miền không hợp lệ. Nhập dạng example.com hoặc dán URL.",
      saved: "Đã lưu $1",
      updated: "Đã cập nhật $1",
      removed: "Đã xóa rule của $1",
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
      undo: "Hoàn tác",
      undone: "Đã hoàn tác",
      dismiss: "Đóng thông báo",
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
      shortcutTitle: "Phím tắt đổi rule: $1",
      shortcutHint: "Xoay vòng rule của website đang mở: tự nhớ → English → TSF",
      shortcutUnset: "chưa gán",
      shortcutChange: "Đổi phím",
      asideNote: "Trạng thái V/E học từ hotkey tự xóa khi đóng/restart browser, trừ khi bật tùy chọn giữ lại. Rule hard luôn được giữ cho lần mở sau.",

      titleNone: "VKey Browser",
      titleProblem: "VKey Browser — chưa làm việc được với VKey, bấm để xem lý do",
      titleOff: "VKey Browser — đang tạm dừng",
      titleHardEnglish: "VKey Browser — $1: English (hard)",
      titleTsf: "VKey Browser — $1: TSF tương thích (hard)",
      titleVietnamese: "VKey Browser — $1: đang nhớ Vietnamese",
      titleEnglish: "VKey Browser — $1: đang nhớ English"
    },
    en: {
      internalSite: "New tab & browser pages",
      unsupportedNote: "VKey does not accept IPv6 addresses or names with “_” yet, so no rule can be set here. VKey still types as usual.",
      masterTitle: "Per-site routing",
      masterHintPopup: "Turn off to use VKey as usual for now",
      masterHintOptions: "Turn off to keep your rules but hand control back to VKey",
      connecting: "Connecting to VKey…",
      connected: "Connected to VKey",
      disconnected: "Not connected to VKey",
      rejected: "VKey refused the connection",
      statusUnavailable: "The extension is not responding",
      helpSetup: "In the VKey menu, turn on Extensions → Browser Integration, then come back here. Needs VKey 4.4.0 or later.",
      helpRestart: "VKey could not start its browser support. In the VKey menu, turn Extensions → Browser Integration off and on again.",
      helpForbidden: "VKey only accepts the extension with its official ID. Install it again from the Releases page.",
      helpBrowser: "The installed VKey does not support this browser yet. Update VKey to 4.4.1 or later.",
      helpUpdate: "VKey does not understand what the extension sent, usually because VKey is older than the extension. Update VKey.",
      helpReload: "Reload the extension on the browser's extensions page.",
      helpDetail: "Details: $1",
      helpLink: "Open the guide",
      scopeLabel: "Apply to",
      routeDefault: "Remember V/E from the hotkey",
      routeEnglish: "Always English (hard)",
      routeTsf: "TSF compatibility (hard)",
      tsfNote: "Needs “Use TSF for apps” turned on in the VKey settings.",
      inheritedFrom: "Following the rule set for $1.",
      exceptionAt: "Exception: $1 does not follow its parent domain's rule.",
      hardEnglishWins: "The hard English rule takes priority.",
      rememberedNone: "Nothing remembered for this site yet. Choose above or press the VKey hotkey.",
      rememberedDefault: "Nothing remembered for this site; using the default: $1",
      rememberedInternal: "The extension does nothing here yet. Choose V/E or a rule to apply it to every new tab, for example English for typing addresses.",
      modeLegend: "V/E for this site",
      modeLegendInternal: "V/E for these pages",
      modeVietnamese: "Vietnamese",
      modeEnglish: "English",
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
      optionsLede: "V/E is remembered from the hotkey. The hard rules below take priority and also cover subdomains.",
      sectionRules: "Hard rules",
      rulesHint: "English locks E and ignores the hotkey. TSF uses the compatibility engine for sites that join or repeat letters.",
      hostnamePlaceholder: "example.com or paste a URL",
      hostnameLabel: "Domain to add",
      internalHint: "Do you type addresses in new tabs? English can be locked just for new tabs and the browser's own pages.",
      internalAdd: "Lock English for new tabs",
      routeLabel: "Mode",
      optionEnglish: "English (hard)",
      optionTsf: "TSF compatibility (hard)",
      optionException: "Remember V/E (exception)",
      add: "Add",
      invalidHostname: "Not a valid domain. Type something like example.com or paste a URL.",
      saved: "Saved $1",
      updated: "Updated $1",
      removed: "Removed the rule for $1",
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
      undo: "Undo",
      undone: "Undone",
      dismiss: "Close this message",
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
      shortcutTitle: "Rule shortcut: $1",
      shortcutHint: "Cycles the rule for the open website: remember → English → TSF",
      shortcutUnset: "not assigned",
      shortcutChange: "Change",
      asideNote: "V/E states learned from the hotkey are cleared when the browser closes or restarts, unless you choose to keep them. Hard rules always persist.",

      titleNone: "VKey Browser",
      titleProblem: "VKey Browser — not working with VKey, click to see why",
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

  // What the user reads instead of a hostname as the rules store it.
  function siteName(language, hostname) {
    return hostname === root.VKeyRules.INTERNAL_HOSTNAME
      ? t(language, "internalSite")
      : root.VKeyRules.displayHostname(hostname);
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

  const api = { LANGUAGES, DEFAULT_LANGUAGE, MESSAGES, normalizeLanguage, t, siteName, apply };
  root.VKeyI18n = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
