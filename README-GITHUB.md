# Sardar Autos & Oil Store Pro Suite — v2.0.1 Ultimate

Windows 10/11 x64 Electron application source. This archive is a **Windows build source package**, not a prebuilt or verified EXE.

## Build on Windows

Requirements: Windows 10/11 x64, Node.js 22 LTS, npm, and internet access.

1. Extract the ZIP.
2. Run `BUILD-WINDOWS.bat`.
3. The script installs dependencies, runs tests, and builds the NSIS installer.
4. Find the setup EXE in `dist/`.

Manual commands:

```powershell
npm install --no-audit
npm test
npm run build -- --publish never
```

## Initial passcode

- Initial PIN: **4132**.
- On the first v2.0 launch, the application performs a one-time PIN migration and sets the PIN to 4132, including installations that had an earlier unknown generated PIN.
- Change it from **Settings → Security → Change Passcode**.
- PIN is stored using Electron `safeStorage` on Windows.

## v2.0 feature additions

- Dashboard cards for customer outstanding balance and tracked-stock retail value.
- Smart top-bar search from v1.0.15 for products, vehicles, customers, mobile numbers, and invoices.
- Vehicle and oil service reminders by odometer and configurable elapsed months (default six months).
- Reports: sales summary, daily cash closing, item-wise sales, vehicle/oil service, stock valuation, monthly comparison.
- Excel-compatible CSV export and print/save-as-PDF workflow.
- Seven-day recycle bin for products, invoices, and service visits, with restore and permanent deletion.
- WhatsApp reminder list for DUE/DUE SOON vehicles, with one reminder per vehicle per local day from this list. User click opens a prefilled WhatsApp chat; messages are not sent automatically.
- Daily, monthly, manual, and shutdown encrypted backups; recycle-bin data is included.
- Tracked stock is deducted on new v2.0 invoices and restored on deletion; editing and recycle-bin restore are stock-aware. Older invoices without `stockAdjusted` are not retroactively adjusted.
- SQLite persistence for recycle-bin records and atomic batch commits for the new workflows.

## Data and backup notes

- SQLite file: Electron `userData/sardar-autos.sqlite3`.
- SQLite payloads and local backups use Electron `safeStorage`.
- `safeStorage` is generally scoped to the Windows user/device. An encrypted backup may not restore under a different Windows account or on another PC.
- Daily/monthly backup retention is 90 daily and 36 monthly files.
- The app attempts an encrypted shutdown backup after flushing the renderer cache to SQLite.

## Verification status

Source syntax and money helper tests pass in the current environment. The feature smoke test is included. However, npm installation timed out in this environment and `better-sqlite3` was unavailable, so the SQLite test suite could not complete. No Windows EXE was built or runtime-tested here. The real shop database, printer, backup restore, and complete Windows workflow still require testing on a Windows computer.

**Do not replace the live shop installation until the Windows build, all tests, and a restore test using a copy of the shop data succeed. Keep the previous release and a separate backup.**
