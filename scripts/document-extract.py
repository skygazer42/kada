# Adapted from Suparagent f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc, Apache-2.0.
# Source/license: third_party/Suparagent/DOCUMENT-INPUT-SOURCES.json.
import base64
import io
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

class AttachmentError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.code = code

_MAX_UNZIPPED = 200 * 1024 * 1024


def extract_document_text(data: bytes, ext: str, name: str) -> str:
    """Extract readable text from PDF or Office documents (.pdf, .docx, .xlsx, .pptx).
    Raises AttachmentError with clear reasons on encrypted, corrupted or invalid files.
    """
    ext = ext.lower()
    if ext in (".docx", ".xlsx", ".pptx"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                if sum(i.file_size for i in zf.infolist()) > _MAX_UNZIPPED:
                    raise AttachmentError(422, "corrupt_document", f"{name} expands to too large a size to read safely.")
        except zipfile.BadZipFile as e:
            raise AttachmentError(422, "corrupt_document", f"{name} is corrupted: {e}") from e
    if ext == ".pdf":
        import pypdf
        try:
            reader = pypdf.PdfReader(io.BytesIO(data))
        except Exception as e:
            raise AttachmentError(422, "corrupt_document", f"{name} is not a valid PDF or is corrupted: {e}") from e

        if reader.is_encrypted:
            try:
                decrypted = reader.decrypt("")
                if not decrypted:
                    raise AttachmentError(422, "encrypted_document", f"{name} is password protected and cannot be read.")
            except AttachmentError:
                raise
            except Exception:
                raise AttachmentError(422, "encrypted_document", f"{name} is password protected and cannot be read.")

        pages_text = []
        for idx, page in enumerate(reader.pages):
            try:
                page_text = page.extract_text() or ""
                if page_text.strip():
                    pages_text.append(f"--- Page {idx + 1} ---\n{page_text.strip()}")
            except Exception:
                continue

        if not pages_text:
            return f"[PDF {name}: {len(reader.pages)} page(s) detected, but no extractable text layer was found (the file may contain scanned images).]"

        result = "\n\n".join(pages_text)
        max_chars = 300_000
        if len(result) > max_chars:
            result = result[:max_chars] + f"\n\n[... Truncated: document exceeded {max_chars} characters ({len(reader.pages)} pages total) ...]"
        return result

    if ext == ".docx":
        import docx
        try:
            doc = docx.Document(io.BytesIO(data))
        except Exception as e:
            raise AttachmentError(422, "corrupt_document", f"{name} is not a valid Word document (.docx) or is corrupted: {e}") from e

        paras = [p.text for p in doc.paragraphs if p.text.strip()]
        table_texts = []
        for table in doc.tables:
            rows = []
            for row in table.rows:
                cells = [cell.text.strip() for cell in row.cells]
                if any(cells):
                    rows.append(" | ".join(cells))
            if rows:
                table_texts.append("\n".join(rows))

        parts = paras
        if table_texts:
            parts.append("\n--- Tables ---\n" + "\n\n".join(table_texts))

        if not parts:
            return f"[Word document {name}: Document has no text content.]"

        result = "\n\n".join(parts)
        max_chars = 300_000
        if len(result) > max_chars:
            result = result[:max_chars] + f"\n\n[... Truncated: document exceeded {max_chars} characters ...]"
        return result

    if ext == ".xlsx":
        import openpyxl
        try:
            wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
        except Exception as e:
            raise AttachmentError(422, "corrupt_document", f"{name} is not a valid Excel spreadsheet (.xlsx) or is corrupted: {e}") from e

        sheet_texts = []
        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            row_lines = []
            for row in sheet.iter_rows(values_only=True):
                if any(c is not None for c in row):
                    row_lines.append("\t".join(str(c) if c is not None else "" for c in row))
                if len(row_lines) > 500:
                    break
            if row_lines:
                truncated_note = f"\n[... Truncated to 500 rows ...]" if len(row_lines) > 500 else ""
                sheet_texts.append(f"--- Sheet: {sheet_name} ---\n" + "\n".join(row_lines[:500]) + truncated_note)

        if not sheet_texts:
            return f"[Excel document {name}: Spreadsheet has no data.]"

        result = "\n\n".join(sheet_texts)
        max_chars = 300_000
        if len(result) > max_chars:
            result = result[:max_chars] + f"\n\n[... Truncated: spreadsheet exceeded {max_chars} characters ...]"
        return result

    if ext == ".pptx":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                slide_re = re.compile(r"^ppt/slides/slide(\d+)\.xml$")
                slide_files = sorted(
                    ((int(m.group(1)), f) for f in zf.namelist() if (m := slide_re.match(f))),
                )
                slides = []
                for idx, sfile in slide_files:
                    if sum(i.file_size for i in zf.infolist()) > _MAX_UNZIPPED:
                        raise ValueError("decompressed size too large")
                    content = zf.read(sfile)
                    root = ET.fromstring(content)
                    texts = [elem.text for elem in root.iter() if elem.tag.endswith("}t") and elem.text]
                    if texts:
                        slides.append(f"--- Slide {idx} ---\n" + " ".join(texts))
                if not slides:
                    return f"[PowerPoint presentation {name}: No text found in slides.]"
                result = "\n\n".join(slides)
                return result[:300_000]
        except Exception as e:
            raise AttachmentError(422, "corrupt_document", f"{name} is not a valid PowerPoint presentation or is corrupted: {e}") from e

    if ext in (".doc", ".xls"):
        return f"[Document {name}: Legacy binary Office format ({ext}). For best results and full text extraction, save as {ext}x.]"

    return f"[Attached document: {name}]"



if __name__ == '__main__':
    try:
        request = json.load(sys.stdin)
        data = base64.b64decode(request['data'], validate=True)
        if len(data) > 25 * 1024 * 1024:
            raise AttachmentError(413, 'too_large', 'Document exceeds 25 MiB.')
        if request['ext'] not in ('.pdf', '.docx', '.xlsx', '.pptx'):
            raise AttachmentError(415, 'unsupported', 'Choose PDF, DOCX, XLSX or PPTX.')
        text = extract_document_text(data, request['ext'], request['name'])
        print(json.dumps({'text': text}, ensure_ascii=False))
    except ModuleNotFoundError:
        print(json.dumps({'error': 'document_dependencies_missing', 'message': 'Configure Python with scripts/document-requirements.txt before reading this document.'}))
    except AttachmentError as error:
        print(json.dumps({'error': error.code, 'message': str(error)}))
    except Exception:
        print(json.dumps({'error': 'document_unreadable', 'message': 'This original document could not be read. The original file was retained.'}))