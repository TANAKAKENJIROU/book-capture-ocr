# Book Capture OCR

**Phiên bản: V1.1.0-alpha.1**
Ứng dụng desktop Windows hỗ trợ chụp trang sách tự động và xử lý OCR (nhận dạng ký tự quang học).

## Chức năng chính

- Chụp trang sách theo quy trình tự động; hỗ trợ màn hình chính và màn hình rời.
- Tự động lật trang và chờ hình ảnh ổn định trước khi chụp.
- OCR tiếng Nhật, tiếng Việt và tiếng Anh bằng Tesseract.js.
- OCR bổ sung vùng đáp án ở đầu trang giải đáp: cắt riêng, tăng kích thước 2 lần và nhận dạng lại để giảm bỏ sót đáp án A–F.
- Xuất báo cáo `*_answer_ocr.json` với trạng thái `detected`, `needs_review` hoặc `missing`; ứng dụng không tự đoán đáp án.
- Xuất nội dung OCR ra TXT; hỗ trợ tạo, gộp và chia PDF.
- Có prompt hỗ trợ biên tập dữ liệu câu hỏi CSV.

## Môi trường

- Windows 10/11 x64.
- Node.js x64 từ 22.12.0 trở lên và npm.
- Kết nối Internet trong lần cài dependencies / tải Electron và dữ liệu ngôn ngữ OCR nếu máy chưa có cache.

## Chạy thử

1. Tải hoặc giải nén mã nguồn vào một thư mục riêng.
2. Cài Node.js x64 đáp ứng yêu cầu ở trên.
3. Nhấp đúp `chay-thu-app.bat`.

## Đóng gói EXE

1. Nhấp đúp `dong-goi-exe.bat`.
2. Chờ quá trình cài dependencies, build và đóng gói hoàn tất.
3. File cài đặt / portable được tạo trong thư mục `release`.

## Dữ liệu ngôn ngữ OCR

Nếu muốn chuẩn bị dữ liệu OCR ngoại tuyến, chép các tệp `jpn.traineddata`, `vie.traineddata` và `eng.traineddata` vào `assets/tessdata/` trước khi build. Không đưa các tệp dữ liệu dung lượng lớn này lên Git nếu không cần thiết; `.gitignore` đã loại trừ chúng.

## Lưu ý

- Đây là bản V1.1.0-alpha.1 đang thử nghiệm. Giữ lại V1.0.1 để có thể quay lui nếu cần.
- Chức năng có thể phụ thuộc vào cấu hình màn hình, thiết bị điều khiển lật trang và môi trường Windows thực tế. Hãy thử với một số trang trước khi chạy một quy trình dài.
- Không có dữ liệu OCR `*.traineddata` đi kèm trong kho mã nguồn.
