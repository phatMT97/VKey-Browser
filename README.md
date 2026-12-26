# VKey Browser

> [!WARNING]
> Đây là tính năng thử nghiệm, hiện chưa phát hành trên Chrome Web Store hoặc
> Firefox AMO.

Extension đồng hành cho [VKey](https://github.com/phatMT97/VKey), tự nhớ chế độ
V/E theo website trong phiên browser và cho phép đặt rule hard. Extension chỉ
trao đổi hostname, route cấu hình và kết quả V/E sau hotkey với native host;
không gửi URL đầy đủ, path, query, nội dung trang hay phím đã gõ.

<p align="center">
  <img src="docs/images/popup-remembered.png" width="250" alt="Popup trên website đang tự nhớ V/E theo hotkey">
  <img src="docs/images/popup-hard-rule.png" width="250" alt="Popup trên www.facebook.com, rule English (hard) kế thừa từ facebook.com">
  <img src="docs/images/popup-exception.png" width="250" alt="Popup trên một tên miền con được đặt ngoại lệ">
</p>

<p align="center"><em>Popup ở ba trạng thái: đang tự nhớ V/E, bị khóa English theo rule
của tên miền cha, và tên miền con được đặt ngoại lệ.</em></p>

## Các chế độ

- **Tự nhớ V/E theo hotkey** — khi đổi V/E bằng hotkey VKey, extension nhớ kết
  quả cho hostname và tự khôi phục khi quay lại trong cùng phiên browser. Có thể
  chọn thẳng V hoặc E trong popup mà không cần hotkey.
- **English (hard)** — luôn bỏ xử lý tiếng Việt và không cho hotkey thay đổi
  trạng thái đã nhớ của tên miền này.
- **TSF tương thích (hard)** — luôn dùng TSF trên editor/forum bị dính chữ sau emoji
  ([VKey #92](https://github.com/phatMT97/VKey/issues/92)); cần bật hỗ trợ ứng
  dụng TSF trong VKey.

Rule hard áp dụng cho cả tên miền con: rule của `facebook.com` cũng có hiệu lực
trên `www.facebook.com` và `m.facebook.com`; rule của tên miền dài hơn được ưu
tiên. Một tên miền con có thể đặt **ngoại lệ** để quay về chế độ tự nhớ dù tên
miền cha đang bị khóa.

**Tab mới và trang nội bộ của browser** (`chrome://…`, `about:…`, file trên máy…)
dùng chung một mục, và mặc định extension không can thiệp ở đó. Mở popup trên một
tab mới để chọn V/E hay rule cho mục này, hoặc bấm **Khóa English cho tab mới**
trong trang tùy chọn: gõ địa chỉ ở tab mới sẽ luôn là tiếng Anh, còn V/E của từng
website vẫn giữ nguyên.

Trạng thái V/E tự học mặc định lưu bằng `storage.session`, nên tự xóa khi browser
đóng/restart; bật **Giữ trạng thái V/E đã học sau khi restart** trong trang tùy
chọn để lưu chúng vào `storage.local`. Rule hard luôn nằm trong `storage.local`
và vẫn còn ở lần mở sau.

Nếu extension được phép chạy trong cửa sổ ẩn danh, trạng thái V/E học ở đó chỉ
nằm trong bộ nhớ, không áp dụng cho cửa sổ thường và bị quên khi đóng cửa sổ ẩn
danh cuối cùng, kể cả khi tùy chọn trên đang bật.

## Yêu cầu

- Windows 10/11.
- VKey từ bản 4.4.0; riêng Cốc Cốc cần từ bản 4.4.1.
- Trong menu VKey, bật **Tiện ích mở rộng → Hỗ trợ trình duyệt (Browser Host)**.
  VKey sẽ hỏi tải `VKeyBrowserHost.exe` nếu chưa có và tự đăng ký native messaging
  host cho các browser.

## Cài trên Chrome, Edge, Cốc Cốc, Brave, Vivaldi hoặc Opera

1. Tải `vkey-browser-chrome-<version>.zip` từ trang
   [Releases](https://github.com/phatMT97/VKey-Browser/releases/latest) và giải nén.
2. Mở `chrome://extensions`, `edge://extensions`, `coccoc://extensions`,
   `brave://extensions`, `vivaldi://extensions` hoặc `opera://extensions`.
3. Bật **Developer mode** và chọn **Load unpacked**.
4. Chọn thư mục vừa giải nén, nơi chứa `manifest.json`.
5. Ghim VKey Browser lên toolbar.

Extension cài kiểu này không tự cập nhật. Mỗi ngày một lần extension hỏi GitHub
tag của bản release mới nhất; khi có bản mới hơn bản đang chạy, popup và trang
options hiện dòng **Có bản mới** dẫn tới trang Releases. Request này không kèm
dữ liệu nào của người dùng, và extension không tự tải hay cài gì.

Khi cập nhật bằng cách chép đè file, bấm **Reload** trên trang extension: browser
giữ lại service worker cũ cho đến khi extension được nạp lại.

Cốc Cốc dùng chung đăng ký native messaging của Chrome và cần VKey từ bản 4.4.1
(với bản cũ hơn, popup báo **VKey từ chối kết nối** và nhắc cập nhật VKey).

Đã kiểm thử trên Windows 11 với `VKeyBrowserHost` build từ mã nguồn VKey 4.4.0 và
4.4.1: Chrome 159, Edge 159, Cốc Cốc 156 và Firefox 160. Brave, Vivaldi và Opera
chưa được kiểm thử trực tiếp.

## Cài tạm trên Firefox

Firefox chưa hỗ trợ `background.service_worker` của Manifest V3, nên cần build
gói có `background.scripts` riêng:

1. Chạy `npm run build:firefox` trong thư mục repo.
2. Mở `about:debugging#/runtime/this-firefox`.
3. Chọn **Load Temporary Add-on**.
4. Chọn `dist/firefox/manifest.json`.

Firefox sẽ gỡ temporary add-on sau khi khởi động lại; cần load lại cho đến khi
có bản XPI được ký qua AMO.

## Sử dụng

Mở website rồi dùng hotkey V/E của VKey như bình thường. Extension nhận trạng
thái kết quả từ native host, nhớ nó cho hostname hiện tại và tự áp dụng khi
chuyển tab, navigation hoặc đổi cửa sổ.

Trong popup, chọn **Luôn gõ English (hard)** hoặc **TSF tương thích (hard)** khi
muốn cấu hình cố định. Chọn **Tự nhớ V/E theo hotkey** để bỏ rule hard và quay
lại chế độ tự học trong phiên. Popup luôn hiển thị rule đang thực sự có hiệu
lực, kể cả khi rule đó được kế thừa từ tên miền cha.

Ô **Áp dụng cho** chọn phạm vi của rule: chính hostname đang mở hoặc một tên
miền cha của nó; các ô chế độ hiển thị rule của phạm vi đang chọn. Với hostname dạng `www.`, mặc định là cả website
(`www.facebook.com` → `facebook.com`). Chọn **Tự nhớ V/E theo hotkey** cho một
tên miền con trong khi tên miền cha có rule hard sẽ tạo ngoại lệ cho riêng tên
miền con đó. Danh sách tên miền cha dừng ở tên miền đăng ký, được đoán bằng
heuristic (`.com.vn`, `.id.vn`, `.co.uk`…) chứ không dùng Public Suffix List.

Mục **V/E của website này** cho biết V/E đang nhớ và đổi được ngay tại chỗ. Nút
**Quên** bên cạnh xóa trạng thái đã nhớ của hostname hiện tại.

Badge trên icon cho biết trạng thái của tab đang mở:

| Badge | Ý nghĩa |
| --- | --- |
| `EN` | Rule English (hard) |
| `TSF` | Rule TSF tương thích (hard) |
| `V` / `E` | Đang nhớ Vietnamese / English cho hostname này |
| `OFF` | Điều hướng theo website đang tắt |
| `!` | Chưa làm việc được với VKey; mở popup để xem lý do và cách xử lý |
| (trống) | Chưa có rule và chưa nhớ gì |

Phím tắt `Alt+Shift+V` xoay vòng rule của website hiện tại (tự nhớ → English →
TSF), không có tác dụng khi điều hướng đang tắt. Đổi phím bằng nút **Đổi phím**
trong trang tùy chọn.

Công tắc **Bật điều hướng theo website** được bật mặc định. Tắt công tắc để tạm
ngừng cả trạng thái theo phiên lẫn rule hard mà không xóa chúng; VKey sẽ trở về
hành vi bình thường.

Ví dụ: tại `google.com` nhấn hotkey để chuyển sang V, tại `github.com` nhấn
hotkey để chuyển sang E. Trong phiên hiện tại, chuyển qua lại hai tab sẽ tự đổi
V → E → V. Nếu đặt `facebook.com` là **English (hard)** thì hostname đó luôn ở E và
không ghi đè trạng thái V/E đã học.

![Trang tùy chọn với danh sách rule, sao lưu và các tùy chọn](docs/images/options.png)

Trang tùy chọn (**Quản lý tất cả tên miền**) cho phép:

- thêm rule bằng tên miền hoặc dán cả URL; tên miền tiếng Việt có dấu được lưu
  bằng punycode nhưng vẫn hiện nguyên dấu;
- tìm tên miền khi danh sách dài, đổi chế độ hoặc xóa từng rule; tên miền con xếp
  ngay dưới tên miền cha;
- **Hoàn tác** (hoặc Ctrl+Z) lần thêm, sửa, xóa, nhập rule hay quên V/E vừa rồi;
- xuất/nhập rule bằng file JSON (nhập là gộp, rule trùng tên miền bị ghi đè);
- đồng bộ rule qua tài khoản browser bằng `storage.sync`. Khi bật, rule ở hai
  phía được gộp. Sau đó thay đổi của một máy (kể cả xóa rule) được áp dụng cho
  máy còn lại, cả khi máy đó đang tắt lúc thay đổi; nếu hai máy cùng sửa trong
  lúc mất kết nối thì rule được gộp và máy đang mở thắng khi trùng tên miền.
  Trạng thái V/E đã học không bao giờ được đồng bộ;
- xem danh sách website đã nhớ V/E, đổi hoặc quên từng website hay tất cả;
- chọn V/E cho **website chưa nhớ V/E**: giữ trạng thái hiện tại (mặc định),
  Vietnamese hoặc English. Đây chỉ là giá trị dùng tạm, không được tính là đã
  nhớ nên badge vẫn trống;
- giữ trạng thái V/E qua restart;
- đổi ngôn ngữ giao diện (Tiếng Việt / English). Giao diện sáng/tối theo hệ
  thống.

Popup và trang tùy chọn hiện **Đã kết nối VKey** khi native host hoạt động. Khi
không được, badge hiện `!`, còn hai trang này nói rõ lý do và cách xử lý:

- **Chưa kết nối VKey** — VKey chưa bật **Hỗ trợ trình duyệt**, hoặc
  `VKeyBrowserHost.exe` không chạy được (tắt rồi bật lại mục này trong menu VKey).
- **VKey từ chối kết nối** — đã kết nối nhưng host không chấp nhận dữ liệu, thường
  do bản VKey cũ hơn extension.

Không cần restart browser: extension thử lại thưa dần (2 giây tăng tới 60 giây),
và thử lại ngay khi mở popup, mở trang tùy chọn hoặc quay lại cửa sổ browser.
Hướng dẫn chi tiết nằm tại
[VKey browser extension guide](https://github.com/phatMT97/VKey/blob/Main/docs/BROWSER_EXTENSION.md).

## Development

1. Install VKey 4.4.0 or later and turn on **Extensions → Browser Integration
   (Browser Host)** in its menu.
2. Open the browser's extension developer page and load this directory unpacked.
3. Use the toolbar popup to set the current domain, or the options page to edit
   all rules.

Chromium development ID: `ccmggbcabaknpjielbiioolpfnpfgkbi`.
Firefox ID: `browser@vkey.phatmt97.github.io`.

Run tests with `npm test` (no dependencies are installed); GitHub Actions runs
the same command on every push and pull request.

`npm run build:chrome` writes an unpacked copy to `dist/chrome` and
`dist/vkey-browser-chrome-<version>.zip`. The zip keeps the manifest `key` so
the extension ID stays the one the native host allows.

To release, bump `version` in `manifest.json` and `package.json`, build, then
publish a GitHub release tagged `v<version>` with that zip attached. Installed
copies compare their own version with the latest release tag, so the tag must
be the manifest version with a leading `v`; pre-releases are ignored.

### Native messaging protocol 2

Context extension gửi cho host có thêm `mode`, tách khỏi `route` hard:

```json
{"protocol":2,"browser":"chrome.exe","hostname":"example.com","route":"default","mode":"vietnamese","focused":true}
```

- `route`: `default`, `english` hoặc `tsf`; lấy từ rule hard trong
  `storage.local`.
- `mode`: `default`, `vietnamese` hoặc `english`; lấy từ trạng thái hostname
  đã nhớ, hoặc từ tùy chọn cho website chưa nhớ V/E.
- `hostname`: rỗng khi `focused` là `false` (browser mất focus, điều hướng đang
  tắt, trang nội bộ chưa được cấu hình, hoặc hostname mà host không nhận như IPv6
  và tên có `_`). Trang nội bộ đã có rule hoặc V/E gửi tên chung
  `browser:internal`; dấu `:` giữ cho nó không trùng hostname thật nào.
- `browser`: tên file exe để host so với tiến trình foreground. Brave, Vivaldi
  và Cốc Cốc dùng user agent của Chrome nên được nhận diện qua
  `userAgentData.brands`, trường `vivExtData` của tab và namespace
  `chrome.coccoc` (Cốc Cốc gửi `browser.exe`).

Extension gửi lại context đang focus mỗi 2 giây: host coi context quá 5 giây là
hết hạn, và host cũ chỉ trả sự kiện hotkey khi nhận được một message. Context
không focus thì không hết hạn nên chỉ gửi một lần. Chromium không báo khi popup
hay một bubble khác của browser đóng lại, nên trong 10 giây sau khi mất focus,
extension kiểm tra lại mỗi 250 ms để áp dụng V/E ngay khi trang có focus trở lại.

Sau khi hotkey V/E được chấp nhận, host gửi event về đúng kết nối browser:

```json
{"protocol":2,"event":"mode-changed","hostname":"example.com","mode":"english"}
```

Host mới tự gửi event này trong khoảng 50 ms, kèm `"push":true` để phân biệt với
câu trả lời cho một context. Với host cũ, event đi cùng câu trả lời kế tiếp nên
badge và popup có thể trễ tới 2 giây.

Host bỏ qua `mode` khác với lần hotkey cuối trên cùng hostname vì coi đó là
context gửi trước khi extension biết về hotkey. Khi sự khác nhau là chủ ý (chọn
V/E trong popup, quên trạng thái…), extension mở kết nối mới để host áp dụng.

Host phải gắn event với hostname đang focus tại thời điểm hotkey được nhận để
việc đổi tab ngay sau đó không ghi nhầm website. Extension ghi mọi event trừ khi
hostname bị rule English hard khóa, kể cả event đến trễ sau khi điều hướng vừa bị
tắt. Ack thông thường như `{"ok":true}` không làm thay đổi trạng thái đã nhớ.

## Giới hạn đã biết

Extension không thể đọc text đang gõ trong address bar/omnibox thông thường.
Vì vậy rule của một website chỉ có hiệu lực sau navigation hoặc khi tab đã có
hostname; không thể phát hiện `google.com` khi người dùng còn đang gõ trước
navigation ([VKey #100](https://github.com/phatMT97/VKey/issues/100)). Nếu hay gõ
địa chỉ ở tab mới, khóa English riêng cho tab mới như trên. Trên một website đang
mở, address bar vẫn theo V/E của website đó.

Trên trang có hostname là địa chỉ IPv6 hoặc chứa `_` thì không đặt được rule; VKey
hoạt động bình thường ở đó.
