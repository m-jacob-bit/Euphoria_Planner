# Queen Valley Apartment Planner

A private, static PWA for the Euphoria Queen Valley payment plan. It is designed to be hosted on GitHub Pages and installed to an iPhone Home Screen.

## What it does

- Verified physical-cheque dates: EGP 60,414.91 on 1 January, 1 April, 1 July and 1 October every year from 2027 through 2036 (40 installments; EGP 2,416,596.40 total). The original sales schedule's first-of-quarter 5th dates and inaccurate rounded amounts are superseded.
- Garage: EGP 50,000 on 5 October every year, 2027–2031. October cheque bundle is EGP 110,414.91.
- Maintenance EGP 268,510 tentatively shown for 4 April 2030, pending physical-cheque date confirmation. Combined April 2030 obligations total EGP 328,924.91.
- Tracks the available balance of the CIB account from which signed cheques will clear.
- Shows the next payment bundle, recommended protected amount, shortfall and days remaining.
- Salary, rent and emergency saving start blank/zero for privacy; enter them in Settings. The configured salary raise defaults to 9% annually from January 2027.
- Monthly Tithe starts at EGP 8,000 and is entered manually in Settings (including zero). It never changes automatically with salary.
- Dashboard safe-to-spend and every monthly forecast row deduct tithe separately from other savings.
- Uses the phased apartment-saving plan discussed with Michael.
- Lets payments be marked paid after they actually clear. Obsolete JSON schedule imports are disabled, including when an old data backup is restored.
- Stores data in browser localStorage only.
- Exports a JSON backup.
- Exports an Apple Calendar `.ics` file with monthly saving reminders and 10-day / 3-day / 1-day payment alerts.
- Works offline after first load.

## Recommended bank structure

1. Keep the existing account from which the signed Euphoria cheques were issued as a dedicated cheque-clearing/property account.
2. Open a second CIB account for everyday spending.
3. Keep apartment savings in the cheque-clearing account rather than moving them out and relying on a later transfer back.
4. Do not treat the protected amount as spendable until the cheque/payment has actually cleared.

This avoids dependence on external transfer limits and reduces the risk of forgetting to return money before a cheque is presented.

## Deploy to GitHub Pages

1. Create a new GitHub repository, for example `queen-valley-planner`.
2. Upload all files in this folder to the repository root.
3. In GitHub: **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select `main` and `/ (root)`, then Save.
6. Open the Pages URL on the iPhone.
7. In Safari, tap **Share → Add to Home Screen**.

The app will then open like a standalone iPhone app.

## Important limitation

GitHub Pages is static hosting. A static PWA cannot reliably wake itself at a future time to send a scheduled notification without a push backend. The app therefore uses Apple Calendar export for device-level reminders. Separate ChatGPT automations can also provide reminder redundancy.

## Privacy

Do not add account numbers, card numbers, passwords, OTPs, or CIB credentials to this app. It does not need them.

## Updating an existing deployment

1. Use Backup data before updating.
2. Extract the new ZIP on your Mac. Upload everything INSIDE the queen-valley-planner folder to the same GitHub repository root, replacing the existing files. Commit the upload. Keep the same Pages deployment settings and URL.
3. After deployment finishes, close and reopen the app while online. If the old screen remains, reload once more to let the updated offline cache take over. Look for Monthly Tithe on the dashboard.
4. Open Settings to review the monthly Tithe amount. Existing saved salary, balance and paid statuses are preserved at the same site address. Older backups receive the EGP 8,000 tithe default when restored.
5. Mac and iPhone still store separate local data. Review Settings on each device.

The tithe is a monthly budget reservation, not a property cheque or a record of a completed donation. Display amounts round to whole EGP; calculations retain decimals.

## Payday edition

- Settings → Salary payday defaults to 27 and supports days 1–31, clamped to month-end when needed.
- The dashboard and 12-row forecast follow payday-to-day-before-next-payday cycles. Property dues are listed in the cycle in which they fall.
- October–December 2026 salaries reserve 23,334 + 23,333 + 23,333 = EGP 70,000. This assumes all three planned contributions are made; the app does not automatically record transfers. The actual bank balance remains the funding check.
- The raise begins with the payday in the configured raise month. Tithe remains manually entered.
- Calendar saving reminders now occur on payday, starting October 2026. If you previously imported a calendar, replace that imported calendar with a fresh export to avoid duplicate or outdated reminders; any other reminder services are unchanged.
- After upload, close all open planner windows and reopen online; reload again if needed. “PAYDAY EDITION” appears at the top. Existing local data and older backups receive payday 27 by default.

## Annual increases edition

Salary compounds by 9% every January from January 2027 by default. The salary setting is the BASE before that first raise, not the latest raised salary. Change the base and first-raise date together if rebasing later.

Rent uses the entered BASE amount (Michael: EGP 12,000, already including November 2026). Rent compounds by 10% each November starting November 2027. November 2027 and 2028 increases are confirmed by Michael; later years are assumptions. Both annual rates and first-increase months are editable. Existing entered salary/rent values are preserved.

Rent is reserved using the rate at the END of the pay cycle: October 27–November 26, 2027 therefore reserves EGP 13,200 for November. This is a monthly budget reservation, not a record that rent was paid.


## Everyday expenses
The Everyday expenses panel imports a private Queen Valley snapshot or CSV exports from the tracker’s Transactions and Balances tabs. Data is sanitized and stored on the device separately from planner settings; the public site never receives it. Reimport updated exports to refresh. The active pay cycle uses the planner’s payday and the Cairo date. The CIB everyday balance is a dated snapshot and is never used as the cheque-account balance. The panel does not claim a live bank or Sheets connection.

## 17 December 2026 verified cheque correction
- Installment dates are the first day of January, April, July and October, all years 2027–2036.
- All 40 installments are exactly EGP 60,414.91 each, including the final one.
- The five EGP 50,000 garage cheques are on October 5, 2027–2031. Maintenance is provisionally April 4, 2030 (verify physical cheque).
- Old mistaken imported schedules no longer override these dates. Existing paid status, bank balance and settings are left intact.
- Previously exported/imported Apple Calendar events with installment dates on the fifth must be removed from the calendar to avoid incorrect duplicate alerts. Export a fresh calendar and verify January 1, 2027.
