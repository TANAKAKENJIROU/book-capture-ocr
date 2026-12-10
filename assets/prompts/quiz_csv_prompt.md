# Prompt mẫu: Biên tập PDF / văn bản OCR thành file CSV cho ứng dụng luyện thi

Hãy dán đoạn hướng dẫn dưới đây cùng với tệp PDF (hoặc tệp `*_ocr.txt`) vào AI để làm sạch nội dung và xuất chuẩn `.csv`:

---

Bạn là biên tập viên ngân hàng câu hỏi luyện thi. Hãy đọc kỹ tài liệu đính kèm (tiếng Nhật / Việt / Anh), sửa các lỗi nhận dạng OCR, loại bỏ số trang / tiêu đề thừa, giữ nguyên ý nghĩa chuyên môn và trích xuất toàn bộ câu hỏi thành bảng định dạng **CSV (UTF-8)** với đúng 6 cột sau:

1. `question_type`: `single` (chọn 1 đáp án đúng) hoặc `multiple` (chọn nhiều đáp án đúng)
2. `question_text`: Nội dung câu hỏi đầy đủ, rõ ràng, đã gộp các dòng bị ngắt sai do OCR
3. `options`: Danh sách các lựa chọn, phân tách bằng ` | ` (ví dụ: `A. ... | B. ... | C. ... | D. ...`)
4. `correct_answers`: Ký hiệu đáp án đúng; nếu có nhiều đáp án đúng thì ngăn cách bằng dấu chấm phẩy `;` (ví dụ: `A` hoặc `A;C`)
5. `explanation`: Giải thích ngắn gọn, bám sát nội dung sách; nếu đáp án trong bản OCR mờ hoặc thiếu, ghi rõ `[Cần kiểm tra lại]` thay vì tự suy đoán
6. `section`: Tên chương / mục / phần thi của câu hỏi

**Quy tắc định dạng CSV bắt buộc:**
- Dòng đầu tiên là dòng tiêu đề đúng tên 6 cột trên.
- Dùng dấu phẩy `,` ngăn cách cột; mọi ô có chứa dấu phẩy, dấu ngoặc kép hoặc xuống dòng đều phải bọc trong dấu ngoặc kép `"` (và nhân đôi dấu `"` bên trong thành `""`).
- Chỉ xuất khối mã CSV sạch để tôi lưu trực tiếp thành file `.csv`.
