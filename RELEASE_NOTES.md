# NovaX v0.1.0 — Release Notes (Windows Portable)

**วันที่เผยแพร่:** 28 พฤศจิกายน 2026  
**ไฟล์ติดตั้ง / ใช้งาน:** `NovaX_Portable_0.1.0.exe` (Windows 10/11 64-bit, ~81.9 MB)

**NovaX** เป็นโปรแกรม Multi-tabbed Terminal, SSH, Telnet และ SFTP Client แบบพกพา (Single-file Portable) ที่ออกแบบมาให้ใช้งานง่าย รวดเร็ว และพกพาไปรันบนเครื่อง Windows อื่นได้ทันทีโดยไม่ต้องติดตั้งโปรแกรมเพิ่ม

---

## ฟีเจอร์หลัก (Highlights)

### 1. การเชื่อมต่อและเทอร์มินัล (Terminal & Connectivity)
- **SSH Client เต็มรูปแบบ:** รองรับการล็อกอินด้วย Password, Private Key + Passphrase, **Jump Host (SSH Gateway)** หลายทอด, Proxy, SSH Compression, Keepalive และ Startup Commands
- **Telnet & Local Shell:** รองรับ Telnet และ Local Terminal (Windows PowerShell, Command Prompt และ PowerShell 7) ผ่าน Native ConPTY (`node-pty`) พร้อมเลือกสไตล์ Prompt ได้ (Modern / Standard / No separation)
- **Graphical SFTP / SSH-Browser:** แผงจัดการไฟล์ระยะไกลด้านข้าง รองรับอัปโหลด (รวมถึง Drag & Drop), ดาวน์โหลด, สร้างโฟลเดอร์, เปลี่ยนชื่อ, ลบไฟล์, **Follow Terminal Folder** ตามโฟลเดอร์ในเทอร์มินัลอัตโนมัติ และรักษาวันที่ไฟล์ (Preserve file dates)
- **แก้ไขไฟล์ระยะไกลได้ทันที:** มาพร้อม **NovaX Text Editor** ในตัว และรองรับการเปิดแก้ไขด้วย External Editor พร้อมซิงก์กลับเซิร์ฟเวอร์อัตโนมัติเมื่อกดบันทึก

### 2. เพิ่มความเร็วในการทำงาน (Workspace & Productivity)
- **Split Terminal 4 โหมด:** แสดงผลได้ทั้งแบบ 1 หน้าจอ, แบ่งครึ่งแนวตั้ง (2-Vertical), แบ่งครึ่งแนวนอน (2-Horizontal) และตาราง 4 หน้าจอ (2x2 Quad Grid)
- **MultiExec Mode:** พิมพ์คำสั่งครั้งเดียวส่งพร้อมกันไปยังทุกเทอร์มินัลที่เปิดอยู่
- **Session Manager & Quick Connect:** จัดกลุ่มเซิร์ฟเวอร์เป็นโฟลเดอร์ซ้อนได้ (Nested Folders), ค้นหาและเชื่อมต่อด่วนจากแถบ Quick Connect, กำหนด **Session Presets**, ปรับแต่งไอคอนโฟลเดอร์/เซิร์ฟเวอร์ (รองรับอัปโหลดรูปไอคอนเอง) และรองรับ Import/Export ไฟล์ `.mxtsessions` และ `.json`
- **Remote Monitoring Bar:** แสดงสถานะ CPU, RAM, Network และ Disk ของเซิร์ฟเวอร์แบบเรียลไทม์ด้านล่างหน้าจอ SSH
- **ปรับแต่งสีและบันทึก Log:** รองรับธีมสีเทอร์มินัล 19 สี (Import/Export `.mxtcolors`, `.ini`, `.json`, `.xres`), Syntax Highlighting (Standard, Shell, Cisco, Perl, SQL), ค้นหาในเทอร์มินัล (`Ctrl+F`), Copy-on-Select, คลิกขวาเพื่อวางพร้อมแจ้งเตือน Multi-line Paste และบันทึก Terminal Output Log อัตโนมัติ

### 3. ระบบ Portable แท้และความปลอดภัย (Portable & Security)
- **ไฟล์ `.exe` เดี่ยวไม่ต้องติดตั้ง:** รันได้ทันทีบน Windows 64-bit โดยไม่ต้องลง Node.js หรือ Runtime เพิ่ม และย้าย Cache ชั่วคราวของระบบไปไว้ใน `%TEMP%\NovaX_Runtime` จึงไม่สร้างโฟลเดอร์ Cache รกเครื่อง
- **เก็บข้อมูลในไฟล์ `NovaX.ini` ไฟล์เดียวข้าง `.exe`:** ไม่มีโฟลเดอร์ `data/` รกข้างตัวโปรแกรม เพียงก๊อปปี้คู่ไฟล์ `NovaX_Portable_0.1.0.exe` + `NovaX.ini` ไปยังเครื่องอื่นหรือแฟลชไดรฟ์ ข้อมูล Sessions, ธีม, ไอคอน และการตั้งค่าทั้งหมดจะติดตามไปด้วยทันที พร้อมปรับหา Home Directory และ SSH Private Key ข้ามเครื่องให้อัตโนมัติ
- **เข้ารหัสรหัสผ่านอัตโนมัติ (AES-256-GCM):** รหัสผ่านและ Passphrase ทั้งหมดใน `[Sessions]`, `[SessionPresets]` และ `[Credentials]` ถูกเข้ารหัสก่อนบันทึกลง `NovaX.ini` เสมอ (ไม่เก็บรหัสผ่านเป็นตัวอักษรธรรมดา) และแปลงรหัสผ่านเดิมในไฟล์เก่าให้เป็นแบบเข้ารหัสโดยอัตโนมัติเมื่อเปิดใช้งาน
- **รองรับ Master Password:** สามารถตั้งค่า Master Password ใน **Settings → Security** เพื่อเข้ารหัสรหัสผ่านทุกจุดด้วยคีย์ส่วนตัว (`scrypt` + `AES-256-GCM`) และเรียกถามรหัสปลดล็อกทุกครั้งที่เปิดโปรแกรม

### 4. การปรับปรุง UI ล่าสุด
- ปรับแถบเครื่องมือด้านบนให้กระชับและทันสมัยขึ้น (นำแถบเมนูเก่าด้านบนสุดออก เหลือเฉพาะ Toolbar หลักและ Quick Connect + Tab Bar)
- โฟกัสเฉพาะโปรโตคอลหลักที่ใช้งานจริง (SSH, Telnet, SFTP และ Local Shell)
- อัปเดตไอคอนแอปพลิเคชัน **NovaX** ใหม่ทั้งบนไฟล์ `.exe`, Title Bar และ Taskbar

---

## วิธีใช้งานแบบพกพา (How to Run)
1. วางไฟล์ **`NovaX_Portable_0.1.0.exe`** ในโฟลเดอร์ที่ต้องการแล้วดับเบิลคลิกเพื่อเริ่มใช้งาน
2. โปรแกรมจะสร้างไฟล์ **`NovaX.ini`** ข้างๆ ไฟล์ `.exe` สำหรับเก็บข้อมูลทั้งหมด
3. เมื่อต้องการย้ายไปใช้งานเครื่องอื่น ให้ก๊อปปี้ทั้ง **`NovaX_Portable_0.1.0.exe`** และ **`NovaX.ini`** ไปด้วยกัน (หรือก๊อปปี้เฉพาะ `.exe` หากต้องการเริ่มต้นใหม่แบบไม่มีข้อมูลเดิม)
