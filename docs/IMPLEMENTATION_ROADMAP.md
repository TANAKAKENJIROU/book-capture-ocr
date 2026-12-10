# Book Capture OCR - Implementation Roadmap

## V1.1.0-alpha.1 - Answer-region OCR

- Giữ nguyên OCR toàn trang hiện tại.
- Với trang có dấu hiệu giải đáp, OCR thêm vùng đầu trang đã cắt và phóng đại 2x.
- Ghi kết quả bổ sung vào TXT và báo cáo JSON theo từng trang.
- Không tự suy luận hoặc tự điền đáp án khi OCR không đọc rõ.

## V1.2.0 - Direct PDF processing

- Nhận PDF cục bộ làm nguồn đầu vào.
- Ưu tiên trích xuất văn bản PDF gốc theo từng trang; chỉ OCR các trang scan hoặc vùng thiếu text.
- Giữ số trang nguồn và báo cáo những trang không trích xuất được.
- Chia PDF đầu ra theo cấu hình hiện có, không cần điều khiển chuột hoặc lật trang.

## V1.3.0 - Background window capture and UI Automation

- Thêm adapter Windows Graphics Capture để chụp riêng cửa sổ reader thay vì chụp toàn màn hình.
- Thêm native helper C# dùng Windows UI Automation để liệt kê cửa sổ và kích hoạt nút trang tiếp theo nếu ứng dụng hỗ trợ.
- Giao tiếp Electron/TypeScript với helper qua Named Pipes.
- Không dùng SetCursorPos, mouse_event hoặc nut-js trong chế độ background.
- Nếu reader không hỗ trợ UI Automation, hiển thị rõ chế độ dự phòng thay vì giả định điều khiển nền luôn hoạt động.

## V1.4.0 - Reader adapters

- Kindle for Windows: kiểm thử riêng theo phiên bản ứng dụng và cấu trúc UI thực tế.
- Chrome/Edge: adapter riêng cho tab/window, ưu tiên DOM/browser automation khi nội dung được phép truy cập; fallback Windows Graphics Capture.
- Adobe Acrobat Reader: PDF direct mode là lựa chọn ưu tiên khi có file PDF gốc.

## V1.5.0 - Isolated VM fallback

- Tùy chọn chạy reader và capture helper trong Windows VM.
- Host giữ nguyên chuột/bàn phím để làm việc khác.
- Có checkpoint, resume, log và kiểm tra trang trùng/mất trang.

## Acceptance criteria

- Main branch V1.0.1 không bị sửa.
- OCR toàn trang cũ vẫn tạo TXT/PDF như trước.
- Với mẫu có hộp đáp án ở đầu trang, kết quả TXT phải có block OCR bổ sung; các trang không rõ phải được gắn needs_review/missing.
- Build TypeScript thành công trên Windows x64 và test với PDF, Kindle for Windows, Chrome/Edge và Acrobat theo từng adapter.
- Không tuyên bố chụp/điều khiển nền cho ứng dụng chưa qua kiểm thử thực tế.
