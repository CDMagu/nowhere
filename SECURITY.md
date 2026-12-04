# Security policy

## Supported versions

Fixes are applied to the current `main` branch. Use the latest release or
reviewed main-branch version; older snapshots are not maintained separately.

## Reporting a vulnerability

Please use this repository's **Security → Report a vulnerability** option to
send a private report when enabled. Do not publish exploit details, passwords,
Garmin tokens, activity data or backups in an issue or pull request.

If private reporting is unavailable, open a minimal issue asking the maintainer
to enable private vulnerability reporting. Include no vulnerability details
or personal data in that request. Wait for a private reporting channel before
sending sensitive information.

A useful private report includes the affected version, a description of the
problem, and reproduction steps using synthetic data. Never access another
person's account or data while testing. Response times depend on maintainer
availability; no response-time guarantee is offered.

## Intended use

This application is designed for one account on a trusted personal computer.
Keep the default loopback address and protect your operating-system account.
Do not expose it to the internet or an untrusted local network. Keep local
data, sign-in tokens, database backups and exports private. See the README
and SETUP guide for the supported installation and update process.


## Credential storage and disconnect

Fitness records and Garmin credentials have separate storage. Docker uses a
persistent credential volume; native installs use a private application-data
directory. Permissions restrict access, but the app does not encrypt tokens.
Full-machine or Docker-volume backups may include them. Keep those backups
private and use operating-system disk encryption where available.

Disconnect in Settings removes known app-managed token files and disables app
access while retaining imported fitness records. It cannot revoke copied tokens,
erase historical backups or remove remote MCP server credentials. Shared legacy
Base64 copies require an explicit terminal cleanup decision. See the setup guide
for locations, migration, retained-copy warnings and reconnect instructions.

If tokens have been exposed, local disconnect alone is insufficient: use
Garmin's account-security options to address external access and do not assume
that deleting a file invalidates its copies.
