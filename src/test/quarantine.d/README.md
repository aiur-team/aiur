# ExUnit test quarantine

Each `<ticket>.txt` file holds the quarantined tests owned by fix ticket `#<ticket>`. One file per ticket keeps two pull requests that quarantine or lift different tickets free of merge conflicts.

Each row has four tab-separated fields: module, full ExUnit test name (describe prefix included, as failures print it, or `*` for the whole module), owner fix ticket (`#<ticket>`, the same number as the file name), and `YYYY-MM-DD` expiry. Blank lines and lines that start with `#` are ignored.

To lift a quarantine, delete the ticket's file.
