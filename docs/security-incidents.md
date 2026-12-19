# Security incident register (Phase 8, part 4)

Every security incident is recorded in **Security → Security incidents** in the admin panel. The overview is at
`/staff/reports/incidents`, which also links from the staff reports page.

## Who does what
- **Compliance and operations** record incidents and work on them. **Audit** reads them. **HR, tellers, support,
  treasury and finance** have no access. Super admins can do everything. Nobody can delete an incident.
- **Only compliance (or a super admin) closes an incident.** A closed incident is final: if the problem comes back,
  record a new incident and mention the old reference.

## Recording an incident
- Title, category, severity, the **detection time** (when the bank became aware), the countries affected and a
  summary. Never put card numbers, PINs or passwords in an incident.
- High and critical incidents need an **owner**.
- The reference (`SEC-YYYYMMDD-XXXXXX`), who reported it and its status (open) are set by the system.
- The detection time cannot be changed afterwards, because it sets the reporting deadlines.

## Action log
Add an entry for each action taken. The system records the time and the staff member, and entries cannot be changed or
removed. Status changes are logged automatically. Status moves forward only: open, investigating, contained, resolved,
closed. A contained or resolved incident can go back to investigating if it flares up again.

## Required reports and deadlines
Tick **Personal data affected** and/or **Cyber incident or cyber offence**. The register then adds the reports the law
requires for the countries ticked, each with a deadline counted from detection:

| Country | When | Report to | Deadline used | Basis |
|---|---|---|---|---|
| Zambia | Personal data | Data Protection Commissioner | 24 hours | Data Protection Act 2021, s49 |
| Zambia | Personal data | Affected customers | 72 hours (target) | Data Protection Act 2021, s49: as soon as practicable |
| Zambia | Cyber | Bank of Zambia | 24 hours (confirm) | BoZ Cyber and Information Risk Management Guidelines 2023 |
| South Africa | Personal data | Information Regulator (eServices portal) | 72 hours (target) | POPIA s22: as soon as reasonably possible |
| South Africa | Personal data | Affected customers | 72 hours (target) | POPIA s22 |
| South Africa | Cyber offence | South African Police Service | 72 hours | Cybercrimes Act 2020, s54 |

These deadlines are defaults taken from published law and guidance. They are not legal advice, and **compliance must
confirm them**: the bank's licence conditions or newer guidance may set others. The period for the Bank of Zambia
report in particular needs confirming.

For each report, record when it was made and the authority's reference, or tick **Not required** and give the reason.
Once a report is recorded as made, it cannot be changed. Required reports cannot be removed, and their deadlines cannot
be edited.

## Closing
Closing needs the root cause, the resolution, and every required report either made or marked not required with a
reason. Lessons learned are optional but recommended.

## Overview and exports
`/staff/reports/incidents` shows the open incidents by severity, reports overdue or due within 12 hours, and incidents
closed in the last 90 days with the average time from detection to close. Exports (CSV, Excel, PDF) cover the
incidents detected in the last year. Every export is recorded in staff security events.
