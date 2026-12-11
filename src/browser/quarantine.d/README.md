# Browser test quarantine

Each `<ticket>.txt` file holds the quarantined Playwright tests tracked by ticket `#<ticket>`. One file per ticket keeps two pull requests that quarantine or lift different tickets free of merge conflicts.

Rows are tab-separated: `BrowserSpec`, spec path, test title, source line, and tracking ticket (`#<ticket>`, the same number as the file name), with an optional `YYYY-MM-DD` expiry. Legacy whole-spec rows use `BrowserSpec`, spec path and ticket. Blank lines and lines that start with `#` are ignored.

To lift a quarantine, delete the ticket's file.
