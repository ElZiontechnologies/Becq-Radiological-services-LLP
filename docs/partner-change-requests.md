# Change requests for the CRM modules (branch `ferature/sureyy`)

From: Compliance module (Module 10, branch `feature/sasiT1`)
Status: please confirm before you merge to `main`

The Compliance module reads your `client` and `equipment` tables through your APIs and never writes to them. Four small changes on your side keep both modules consistent with BECQ's real QA reports.

---

## 1. AERB Equipment Id format

**Why:** In every BECQ report the AERB Equipment Id is `G-XR-` + 6 digits (e.g. `G-XR-110499`, 11 chars). Right now `equipment.aerb_equipment_id` is `VARCHAR(60)` with no check, so typos get through. Compliance flags machines with a missing or wrong Id.

**Change:**
- New migration (your next V number): `ALTER TABLE equipment ADD CONSTRAINT equipment_aerb_id_format CHECK (aerb_equipment_id IS NULL OR aerb_equipment_id ~ '^G-XR-[0-9]{6}$');`
- Before the constraint, store the field uppercased and trimmed, the same way as `serial_norm`.
- In the form, show the error "AERB Equipment Id must look like G-XR-123456" on the field.
- The field stays optional (blank is allowed).

**Done when:** a test shows that `G-XR-110499` saves, blank saves, and `GXR110499` and `G-XR-11049` are rejected with `field = aerbEquipmentId`.

## 2. Client documents: real file upload

**Why:** `client_document.link_or_file` only stores text. AERB licences and NABH certificates should be uploaded and kept as files. Compliance has a shared file service that saves files in PostgreSQL (`stored_file`), so backups cover them. Please use the same service so both modules store files the same way.

**Change:**
- Add `file_id BIGINT REFERENCES stored_file(id)` to `client_document` and make `link_or_file` nullable. Add `CHECK (file_id IS NOT NULL OR link_or_file IS NOT NULL)`.
- Upload: call `FileStorageService.store(multipartFile, "client_document", user)`, which returns the `StoredFile` (use its `id()`). Download: `GET /api/files/{id}`.
- Rules (enforced by the service): PDF/JPG/PNG only, max 2 MB, content type checked from the bytes.

**Done when:** you can upload a PDF on the client page, download it again, and a 3 MB file or an `.exe` is rejected.

## 3. Migration numbers

**Why:** two branches adding `V3__…` will make Flyway fail on `main`.

**Agreement:**
- Other modules use the numbers below **V20**.
- Compliance uses **V20 and above**.
- Whoever merges second checks there are no duplicate V numbers.

---

Questions → Sasi (Compliance).
