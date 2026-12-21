# Team administration in 2.9

Menu labels here refer to the English interface. The language switcher also
offers German and Swedish. Operator-supplied names, units and imported values
are data, not translation keys.

## Employees without credentials

HR can create an **Employee** with **No personal login** in **Employees**.
Do not enter a placeholder email address. Configure a PIN separately in the
employee profile and pair a PIN-enabled terminal. An employee without a
personal session cannot scan a QR code or use the PWA. HR and direct managers
can still use their authorised proxy workflows. Managers and HR administrators
must retain personal logins.

In **Account & access → Enable login**, provide the email and password together.
Revoking it removes both and invalidates login sessions. The employee number,
PIN, working-time history and reporting relationship remain intact. The policy
for direct web time booking is separate: review it before granting a login.
Clients reading employee records must allow `email: null`.

## Weekly shift plans

1. HR creates reusable work schedules first. In work schedule administration
   expand **Shift plans** and select a week. Dates are Monday through Sunday
   in the installation's timezone, not rolling 168-hour intervals.
2. Enter a name, select one schedule per participating employee and save a
   draft. Leave a person on the regular assignment to exclude them. Or open
   **CSV import**, download the template and import a complete set for the week.
3. Review the saved assignments. A draft does not affect time recording.
   Explicitly confirm activation to apply the selected schedules.
4. An active plan overrides the direct schedule, default and built-in fallback
   for the effective dates only. Initial activation during a week starts today,
   not retroactively. A replacement of an active plan takes effect directly
   from the next local day, or from the Monday if it is still in the future.
   Revocation restores the regular assignments on the same boundary.
5. The change history records actor, time and effective date. Closed days
   retain the published rules. A deleted underlying schedule falls back for
   present and future days. The permanent assignment itself never changes.
   A stale editor must reload before saving.

### Import example

Use UTF-8, semicolons and exactly this header. Keep leading zeros. Supply the
same Monday in `YYYY-MM-DD` in each record. The example uses synthetic numbers
and schedule names; substitute existing active employees and exact names.

```csv
personalNo;weekStart;workSchedule
0042;2027-01-04;Morning
0071;2027-01-04;"Reception; afternoon"
```

Quote names containing a semicolon and double any embedded quote. Do not put
line breaks inside fields. Use at most 500 records and 80,000 characters.
A duplicate person, unknown number, inactive employee, missing schedule,
incorrect week or malformed record rejects the whole file. Fix the indicated
lines before retrying. Replacing an existing week always needs confirmation;
the file replaces the assignments, it is not appended.

## Activity quantities

Capture is **off by default** for the installation. A manager or HR
administrator may enable it in **Projects**. Output linked to a named person
can reveal individual performance. Before enabling, define the purpose,
access and retention rules, consult employee representatives where applicable
and review who may receive customer exports. This is not a payroll calculation.

Use a project with an activity catalog, not service orders. Assign employees
to it. Set a short unit such as `carts` on each activity requiring the optional
prompt. A blank unit disables the prompt. No conversion is performed when a
unit changes. Quantities are positive whole numbers; missing is not zero.

For PIN terminals, enable **activity selection** on the paired device.
After a switch, the next activity is already running. A single tap on
**Clock out** ends attendance first. In both cases the keypad then identifies
the **finished** activity, time span and unit. Enter a positive whole number
and save, or **Skip**. The keypad expires after 30 seconds; no second PIN is
needed. The permission is single-use, cannot book time, is bound to the
paired device and expires on the next identification. Walking away without
closing a prompt can let the next person enter a value during those seconds.
Save or skip before handing over the terminal. If a quantity cannot be
confirmed, check the entry editor rather than repeating the time booking.

Open a closed booking's project editor to add, change or remove a quantity.
It does not alter clock-in, clock-out or time approval. Employees can correct
their own bookings. Direct managers and HR can also open an authorised
segment from the customer report. A correction retains the stored unit.
Changing the activity drops its earlier quantity; a split never duplicates it.

Customer reports and CSV show closed, non-rejected, non-voided segments, with
gross hours and separate totals by person, activity and original unit. Time
without a quantity is listed separately. The ERP export is unchanged.
Turning capture off hides the data and columns and rejects new input. Stored
values reappear when re-enabled; disabling is not deletion. Previously
downloaded files are not recalled.

## Installation branding (Team and Solo)

HR or the Solo owner can edit the installation identity in **Settings**.
Use a short name, a square PNG or JPEG (up to 2 MB; use a simple logo that
compresses well), a primary colour and an optional public HTTPS support link.
These settings appear before sign-in. Do not enter credentials, private URLs,
personal data or a logo you are not permitted to use.

Check login, navigation, the terminal and a newly generated HR working-time
PDF. A terminal-specific logo keeps priority. The installation provides
app and kiosk manifests with 192- and 512-pixel icons. Existing launchers
may retain the old name or icon. Reopen the app, allow the update to finish,
reload and check a newly saved shortcut. Do not clear site data on a paired
terminal: that removes its device credential.
Reset the settings to restore the product defaults. The product version,
source and licence links remain available; the operator's support link does
not represent official project endorsement.

The shared online demos let you try the preview without publishing changes
to other visitors. To test saving, PWA installation or PDF branding, use
your own installation. See [demo deployment](CONTAINER_DEPLOYMENT.md#shared-demos).
