# แอปรวมภาพถ่ายประจำวัน (หน้าตาแบบกล้อง)

ผู้ร่วมงานเปิดลิงก์ ถ่ายภาพหรือเลือกจากอัลบั้ม ภาพเข้าไดรฟ์กลางของงานโดยอัตโนมัติ

| ส่วน | ที่อยู่ | หน้าที่ |
|---|---|---|
| Frontend | GitHub + Vercel (โฟลเดอร์รากนี้) | หน้ากล้อง ย่อภาพ ส่งขึ้นไดรฟ์ |
| ไดรฟ์ | Google Apps Script (`apps-script/`) | รับภาพ เก็บลงโฟลเดอร์ Drive |
| ข้อมูลอื่น | Supabase (`supabase/migration.sql`) | ชื่องาน ตัวนับภาพ รายการภาพที่ส่ง |

โฟลเดอร์ Drive กลาง: https://drive.google.com/drive/folders/1BttUSQEs9GSZ7Q1bbfeT0Bsisf_vt0TS
(FOLDER_ID = `1BttUSQEs9GSZ7Q1bbfeT0Bsisf_vt0TS`)

ภาพเก็บเป็น `โฟลเดอร์กลาง / <ชื่องาน> / <yyyy-MM-dd> / เวลา_ชื่อ_รหัสสุ่ม.jpg`

## 1) Supabase
รัน `supabase/migration.sql` แล้ว (บันทึกไว้เป็นอ้างอิง) และใส่ URL/publishable key ใน `config.js` แล้ว
ถ้าอยากเปลี่ยนชื่อ "ภาพถ่ายประจำวัน" ให้แก้ในตาราง `events`

## 2) Apps Script (ไดรฟ์)
1. script.google.com > โครงการใหม่ วาง `apps-script/Code.gs` และแทนที่ `appsscript.json` (เปิด Show manifest ที่ Project Settings)
2. Project Settings > Script properties
   - `FOLDER_ID` = `1BttUSQEs9GSZ7Q1bbfeT0Bsisf_vt0TS`
   - `ADMIN_PASSCODE` = รหัสผู้ดูแล สำหรับสร้าง/เปลี่ยนชื่อ/ลบโฟลเดอร์
   - `PASSCODE` = รหัสเข้าร่วมงาน (แนะนำ)
   - `SUPABASE_URL` และ `SUPABASE_SERVICE_KEY` = ใช้บันทึกรายการภาพลง Supabase (ใช้ service_role แบบ legacy ที่ขึ้นต้น `eyJ` ถ้าไม่ใส่ อัลบั้มจะว่าง)
3. Run `testSetup` แล้วกดอนุญาตสิทธิ์
4. Deploy > New deployment > Web app: Execute as **Me**, Who has access **Anyone** แล้วคัดลอกลิงก์ `/exec`

แก้โค้ดภายหลังต้อง Deploy > Manage deployments > Edit > New version

## 3) Frontend (GitHub + Vercel)
1. แก้ `config.js`: ใส่ `GAS_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`
2. push ขึ้น GitHub แล้ว Import ที่ Vercel (Framework: Other ไม่ต้องมี build)
3. ทำ QR Code จากลิงก์ Vercel แปะหน้างาน
   หลายงานใช้ลิงก์ `?e=newyear2027` และเพิ่มแถวในตาราง `events` ด้วย slug เดียวกัน

## หมายเหตุ
- กล้องสดต้องเปิดผ่าน HTTPS (Vercel ใช้ได้) ถ้าเบราว์เซอร์ไม่อนุญาตกล้อง ปุ่มชัตเตอร์จะเปิดกล้องของเครื่องแทน
- ภาพถูกย่อเหลือด้านยาว 2000px (JPEG 85%) ก่อนส่ง แก้ `MAX_SIDE` ใน `app.js` ได้
- `service_role` key เก็บที่ Script Properties เท่านั้น ห้ามใส่ใน `config.js`

## อัลบั้มกลางและการลบภาพ
- ทุกคนกด "ดูอัลบั้ม" มุมขวาบนเพื่อดูภาพทั้งหมดของงาน (แท็บ "ของฉัน" แสดงภาพที่ส่งจากเบราว์เซอร์นี้)
- ผู้ถ่ายลบได้เฉพาะภาพของตัวเอง ระบบจำเครื่องด้วยรหัสสุ่มในเบราว์เซอร์ (ล้างข้อมูลเบราว์เซอร์ = ลบภาพเก่าเองไม่ได้)
- ภาพที่ลบจะย้ายไปถังขยะของ Drive เจ้าของโฟลเดอร์กู้คืนได้ภายใน 30 วัน
- ภาพในอัลบั้มแสดงผ่านลิงก์ Drive โฟลเดอร์กลางจึงต้องแชร์แบบ "ทุกคนที่มีลิงก์ = ผู้อ่าน (Viewer)" ไม่ควรเป็นผู้แก้ไข เพราะจะลบไฟล์ต้นฉบับได้ทั้งโฟลเดอร์
