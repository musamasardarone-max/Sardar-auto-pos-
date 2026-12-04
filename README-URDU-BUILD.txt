SARDAR AUTOS & OIL STORE PRO SUITE v2.0 ULTIMATE
================================================

یہ Windows 10/11 (64-bit) کے لیے سورس پیکج ہے، پہلے سے بنا ہوا EXE نہیں۔

ابتدائی پاس کوڈ: 4132
پاس کوڈ تبدیل کرنے کے لیے: Settings > Security > Change Passcode
پہلی مرتبہ v2.0 چلانے پر پرانا نامعلوم PIN ایک مرتبہ 4132 سے تبدیل ہو جائے گا۔
نیا PIN Windows کی محفوظ اسٹوریج میں محفوظ کیا جاتا ہے۔

EXE بنانے کا طریقہ:
1) Windows کمپیوٹر پر Node.js 22 LTS انسٹال کریں۔
2) ZIP مکمل Extract کریں۔
3) BUILD-WINDOWS.bat پر Double-click کریں۔
4) انٹرنیٹ سے Electron اور SQLite dependencies ڈاؤن لوڈ ہوں گی۔
5) تمام ٹیسٹ کامیاب ہوں تو dist فولڈر میں Setup EXE بنے گا۔

v2.0 میں شامل تبدیلیاں:
- Dashboard پر Customer Due اور Stock Retail Value کارڈز۔
- ایک ہی بل میں stock کی کٹوتی؛ پرانے بل edit/delete/restore کرنے پر پرانی stock history کی حفاظت۔
- Vehicle/Oil Service میں KM کے ساتھ وقت کی بنیاد پر DUE اور DUE SOON reminder (default 6 months، Settings سے تبدیل کریں)۔
- Sales، Daily Cash Closing، Item-wise Sales، Vehicle Service، Stock Valuation اور Monthly Comparison reports۔
- CSV (Excel compatible) export اور Print/Save as PDF۔
- 7 دن کا Recycle Bin: Products، Invoices اور Service visits کی Restore / Permanent Delete۔
- WhatsApp DUE/DUE SOON reminder list؛ ایک گاڑی کے لیے فہرست سے ایک دن میں ایک reminder۔ WhatsApp خودکار bulk send نہیں کرتا؛ ہر chat صارف کے کلک سے کھلتی ہے۔
- Daily، Monthly اور Shutdown encrypted backups؛ backup retention policy برقرار۔
- ابتدائی PIN 4132 اور Settings میں PIN تبدیل کرنے کا نیا ڈائیلاگ۔
- SQLite میں Recycle Bin کی محفوظ کاری اور backup/restore میں شامل کرنا۔

ڈیٹا حفاظت:
- SQLite app_data کو Electron safeStorage کے ذریعے encrypt کیا جاتا ہے۔
- safeStorage Windows user/device سے وابستہ ہو سکتا ہے؛ encrypted backup دوسرے PC یا Windows account پر لازماً restore نہیں ہوگا۔
- پرانے بلوں میں stockAdjusted flag موجود نہ ہو تو انہیں delete کرنے پر خودکار stock واپس نہیں بڑھایا جاتا، تاکہ پرانے ڈیٹا میں stock غلط نہ ہو۔ نئے v2.0 بلوں میں stock adjustment محفوظ کیا جاتا ہے۔
- روزانہ/ماہانہ backups Documents/Sardar Autos Backups میں بنتے ہیں۔

ضروری عملی ٹیسٹ:
- اصل دکان کے ڈیٹا کی نقل پر migration اور restore کریں۔
- invoice save/edit/delete/restore، stock، service history، reminders، CSV/PDF، printer اور backup restore ٹیسٹ کریں۔
- پرانا ورژن اور اس کا الگ backup کامیاب ٹیسٹ تک محفوظ رکھیں۔

نوٹ:
اس پیکج میں سورس کوڈ اور Windows build setup شامل ہے۔ اس کام کے ماحول میں npm native dependencies انسٹال نہیں ہو سکیں، اس لیے Windows EXE یہاں build یا runtime-test نہیں کیا گیا۔ Windows پر BUILD-WINDOWS.bat چلا کر tests پاس ہونے کے بعد Setup EXE تیار ہوگا۔
